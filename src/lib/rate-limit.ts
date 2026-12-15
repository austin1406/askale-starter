import "server-only";
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { hasEnv } from "@/lib/env";
import { site } from "@/site.config";

/**
 * 5 contact submissions per IP per 10 minutes (sliding window).
 * Without Upstash keys (local dev) limiting is skipped.
 */
const limiter = hasEnv("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, "10 m"),
      prefix: `${site.slug}:rl:contact`,
      analytics: false,
    })
  : null;

export async function checkContactRateLimit(ip: string) {
  if (!limiter) return { ok: true as const, skipped: true };
  const { success } = await limiter.limit(ip);
  return { ok: success, skipped: false };
}

/** 5 sign-in link requests per IP per 10 minutes, so nobody can flood an inbox or Supabase's email limit. */
const loginLimiter = hasEnv("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(5, "10 m"),
      prefix: `${site.slug}:rl:admin-login`,
      analytics: false,
    })
  : null;

export async function checkLoginRateLimit(ip: string) {
  if (!loginLimiter) return { ok: true as const, skipped: true };
  const { success } = await loginLimiter.limit(ip);
  return { ok: success, skipped: false };
}

/**
 * Texts and emails sent by hand from /admin: 30 per signed-in user per 10 minutes. Stops a stuck
 * button or a leaked session from burning through the month's texts.
 */
const adminSendLimiter = hasEnv("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")
  ? new Ratelimit({
      redis: Redis.fromEnv(),
      limiter: Ratelimit.slidingWindow(30, "10 m"),
      prefix: `${site.slug}:rl:admin-send`,
      analytics: false,
    })
  : null;

export async function checkAdminSendRateLimit(userKey: string) {
  if (!adminSendLimiter) return { ok: true as const, skipped: true };
  const { success } = await adminSendLimiter.limit(userKey);
  return { ok: success, skipped: false };
}

/**
 * One cheap Redis command (PING) for the health check. Better Stack calls the health check every
 * few minutes, which keeps a free-plan Upstash database from being archived for inactivity.
 * Gives up after 3 seconds so a slow Redis can't hang the check.
 */
export async function pingRedis(): Promise<"ok" | "not configured" | "unreachable"> {
  if (!hasEnv("UPSTASH_REDIS_REST_URL", "UPSTASH_REDIS_REST_TOKEN")) return "not configured";
  try {
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("timed out after 3s")), 3000),
    );
    const reply = await Promise.race([Redis.fromEnv().ping(), timeout]);
    return reply === "PONG" ? "ok" : "unreachable";
  } catch (err) {
    console.error("[health] redis check failed:", err instanceof Error ? err.message : err);
    return "unreachable";
  }
}
