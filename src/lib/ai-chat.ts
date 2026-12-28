import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { hasEnv, isProd } from "@/lib/env";
import { hoursRows } from "@/lib/hours";
import { formatPhone } from "@/lib/phone";
import { fill } from "@/lib/template";
import { site } from "@/site.config";

const cfg = site.modules.aiChat;
/** "YYYY-MM" in the business's time zone. */
export const localMonth = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone, year: "numeric", month: "2-digit" }).format(d);

const hasRedis = () => hasEnv("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN");

/**
 * The chat shows only when it's switched on and has its key. In production it also needs
 * Upstash, because the per-visitor limit and the monthly cap are what keep the bill bounded.
 */
export function aiChatAvailable() {
  return cfg.enabled && hasEnv("ANTHROPIC_API_KEY") && (hasRedis() || !isProd);
}

export const aiChatGreeting = () => fill(cfg.greeting);

// ── Limits ────────────────────────────────────────────────────────────────────
/** 20 chat messages per visitor IP per 10 minutes. */
const limiter = hasRedis()
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(20, "10 m"),
      prefix: `${site.slug}:rl:chat`,
      analytics: false,
    })
  : null;

export async function checkChatRateLimit(ip: string) {
  if (!limiter) return true;
  return (await limiter.limit(ip)).success;
}

/** Counts this month's visitor messages; false once the site's monthly cap is reached. */
export async function takeMonthlyChatSlot() {
  if (!hasRedis()) return true;
  const redis = Redis.fromEnv();
  const month = localMonth(new Date());
  const key = `${site.slug}:aichat:${month}`;
  const used = await redis.incr(key);
  if (used === 1) await redis.expire(key, 60 * 60 * 24 * 40);
  return used <= cfg.monthlyMessageCap;
}

/** Visitor chat messages counted for a month ("YYYY-MM"), for the monthly report. */
export async function chatMessagesInMonth(month: string) {
  if (!cfg.enabled || !hasRedis()) return null;
  return Number((await Redis.fromEnv().get(`${site.slug}:aichat:${month}`)) ?? 0);
}

// ── Prompt ────────────────────────────────────────────────────────────────────
/** Built once per deploy from site.config.ts, so it stays identical between requests (cache-friendly). */
const contactUrl = `${site.url}/contact`;
const bookingUrl = site.bookingUrl.startsWith("http") ? site.bookingUrl : `${site.url}${site.bookingUrl}`;

const SYSTEM_PROMPT = `You are the website chat assistant for ${site.name}, a local business. You talk with visitors to ${site.url}.

Your job: answer questions about the business using only the facts below, and help the visitor take the next step (call, send the contact form, or book).

How to answer:
- Keep replies short: one to three sentences, plain text, no markdown, no lists unless asked.
- Use only the facts below. If something isn't covered (exact prices, availability on a date, a diagnosis), say you're not sure and suggest calling ${formatPhone(site.phone)} or sending the contact form at ${contactUrl}. Never guess or invent prices, guarantees, staff names or policies.
- If the visitor wants a quote, a visit or a callback, point them to the contact form (${contactUrl}) or booking (${bookingUrl}). Don't collect phone numbers or addresses in the chat.
- If it sounds like an emergency, tell them to call ${formatPhone(site.phone)} right away.
- Stay on topic. For anything unrelated to ${site.shortName}, politely say you can only help with questions about the business.
- Be warm and plain-spoken, like a helpful person at the front desk. Don't say you are an AI model unless asked; if asked, say you're an automated assistant for ${site.shortName}.

Facts about ${site.name}:
- What they do: ${site.description}
- Services: ${site.services.map((s) => `${s.title} (${s.body})`).join("; ")}
- Areas served: ${site.areaServed.join(", ")}
- Phone: ${formatPhone(site.phone)}. Email: ${site.email}
- Hours (${site.timeZone}): ${hoursRows().map(([d, h]) => `${d} ${h}`).join(", ")}
${site.faqs.map((f) => `- Q: ${f.q} A: ${f.a}`).join("\n")}
${cfg.extraFacts.map((f) => `- ${f}`).join("\n")}`.trim();

// ── Reply ─────────────────────────────────────────────────────────────────────
export type ChatTurn = { role: "user" | "assistant"; content: string };

const FALLBACK_REPLY = `Sorry, I can't help with that one. Please call ${formatPhone(site.phone)} or send us a message at ${contactUrl}.`;

let client: Anthropic | null = null;

/**
 * One short reply. Runs inside the request because the visitor is waiting for it; it's capped
 * at a small max_tokens and low effort so it returns in a few seconds.
 */
export async function chatReply(history: ChatTurn[]): Promise<string> {
  client ??= new Anthropic({ timeout: 25_000, maxRetries: 1 });
  // Server-side refusal fallback exists for Opus and Sonnet, not Haiku; a refusal on Haiku
  // gets the polite fallback reply below instead.
  const fallback = cfg.model.startsWith("claude-haiku")
    ? {}
    : { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };
  const response = await client.beta.messages.create({
    model: cfg.model,
    max_tokens: 2000,
    output_config: { effort: "low" },
    ...fallback,
    cache_control: { type: "ephemeral" },
    system: SYSTEM_PROMPT,
    messages: history,
  });

  if (response.stop_reason === "refusal") return FALLBACK_REPLY;
  const text = response.content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("")
    .trim();
  return text || FALLBACK_REPLY;
}
