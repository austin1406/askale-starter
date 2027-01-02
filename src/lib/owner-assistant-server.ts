import "server-only";
import { randomInt } from "node:crypto";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

import { hasEnv } from "@/lib/env";
import type { Lead } from "@/lib/leads";
import { sendSms } from "@/lib/messaging/sms";
import {
  ASSISTANT_SYSTEM_PROMPT,
  IntentSchema,
  confirmText,
  contextForPrompt,
  localDay,
  newCode,
  whenLabel,
  type AssistantContext,
  type CtxBooking,
  type CtxLead,
  type Intent,
  type PendingAction,
} from "@/lib/owner-assistant";
import { zonedTime } from "@/lib/hours";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { fill } from "@/lib/template";
import { reachLead } from "@/modules/shared";
import { site } from "@/site.config";

const cfg = site.modules.textAssistant;
export const OWNER_KIND = "owner_assistant";
export const MAX_CODE_ATTEMPTS = 3;

export const canMoveBookings = () => hasEnv("CAL_API_KEY");
export const aiAvailable = () => hasEnv("ANTHROPIC_API_KEY");

/** A text to the owner. Counts toward smsMonthlyCap unless textAssistant.countsTowardTextCap is false. */
export function textOwner(to: string, body: string) {
  return sendSms({ to, body, kind: OWNER_KIND, ignoreCap: !cfg.countsTowardTextCap });
}

/** Owner texts handled so far this month (business time zone), for monthlyCommandCap. */
export async function commandsThisMonth(now = new Date()) {
  const db = getSupabaseAdmin();
  if (!db) return 0;
  const start = zonedTime(`${localDay(now).slice(0, 7)}-01`, "00:00").toISOString();
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("kind", "owner_command")
    .eq("direction", "inbound")
    .gte("created_at", start);
  return count ?? 0;
}

/** What the assistant can see: bookings from the start of today to 14 days out, and open leads from the last 60 days. */
export async function loadContext(now = new Date()): Promise<AssistantContext> {
  const db = getSupabaseAdmin();
  const base = { nowIso: now.toISOString(), canMoveBookings: canMoveBookings() };
  if (!db) return { ...base, bookings: [], leads: [] };
  const startOfToday = zonedTime(localDay(now), "00:00").toISOString();
  const [b, l] = await Promise.all([
    db
      .from("bookings")
      .select("id, cal_uid, title, name, email, phone, starts_at")
      .eq("status", "booked")
      .gte("starts_at", startOfToday)
      .lt("starts_at", new Date(now.getTime() + 15 * 86400_000).toISOString())
      .order("starts_at", { ascending: true })
      .limit(40),
    db
      .from("leads")
      .select("id, created_at, name, email, phone, message, source, stage, sms_consent")
      .in("stage", ["new", "contacted", "quoted", "booked"])
      .gte("created_at", new Date(now.getTime() - 60 * 86400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(40),
  ]);
  return { ...base, bookings: (b.data ?? []) as CtxBooking[], leads: (l.data ?? []) as CtxLead[] };
}

let client: Anthropic | null = null;

/** Asks Claude what the owner wants. Null on a refusal or an answer that doesn't fit the schema. Throws on API errors. */
export async function interpret(text: string, ctx: AssistantContext): Promise<Intent | null> {
  client ??= new Anthropic({ maxRetries: 1 });
  const response = await client.messages.parse(
    {
      model: cfg.model,
      max_tokens: 2000,
      output_config: { effort: "low", format: zodOutputFormat(IntentSchema) },
      system: [{ type: "text", text: ASSISTANT_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
      messages: [
        {
          role: "user",
          content: `${contextForPrompt(ctx)}\n\nThe owner's text:\n<owner_text>${text.slice(0, 1000)}</owner_text>`,
        },
      ],
    },
    { timeout: 30_000 },
  );
  if (response.stop_reason !== "end_turn") return null;
  const parsed = IntentSchema.safeParse(response.parsed_output);
  return parsed.success ? parsed.data : null;
}

// ── Pending actions ───────────────────────────────────────────────────────────
/** Saves a change that needs the code (dropping any older one still waiting) and returns the text to send. */
export async function savePending(ask: string, action: PendingAction, now = new Date()) {
  const db = getSupabaseAdmin();
  if (!db) return "The database isn't connected, so I can't do that right now.";
  await db.from("assistant_actions").update({ status: "cancelled", result: "replaced by a newer request" }).eq("status", "pending");
  const code = newCode(randomInt);
  const { error } = await db.from("assistant_actions").insert({
    status: "pending",
    attempts: 0,
    code,
    action,
    summary: ask.slice(0, 1000),
    expires_at: new Date(now.getTime() + cfg.confirmMinutes * 60_000).toISOString(),
  });
  if (error) throw new Error(`Couldn't save the pending action: ${error.message}`);
  return confirmText(ask, code);
}

type Row = { id: string; code: string; action: PendingAction; summary: string; attempts: number; expires_at: string };

async function latestPending() {
  const db = getSupabaseAdmin();
  if (!db) return null;
  const { data } = await db
    .from("assistant_actions")
    .select("id, code, action, summary, attempts, expires_at")
    .eq("status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as Row | null) ?? null;
}

export async function cancelPending() {
  const db = getSupabaseAdmin();
  const row = await latestPending();
  if (!db || !row) return "Nothing was waiting, so there's nothing to cancel.";
  await db.from("assistant_actions").update({ status: "cancelled", result: "owner said no" }).eq("id", row.id).eq("status", "pending");
  return "Okay, cancelled. Nothing was sent or changed.";
}

/**
 * The owner texted a 4-digit code. Runs the matching pending change once.
 * Never throws: whatever happens, the owner gets a text saying so (a thrown error here could
 * make Inngest retry after the change already ran).
 */
export async function confirmPending(code: string, now = new Date()): Promise<string> {
  const db = getSupabaseAdmin();
  if (!db) return "The database isn't connected, so I can't do that right now.";
  const row = await latestPending();
  if (!row) return "There's nothing waiting for a code. Text me what you'd like to do.";
  if (new Date(row.expires_at).getTime() < now.getTime()) {
    await db.from("assistant_actions").update({ status: "cancelled", result: "code expired" }).eq("id", row.id);
    return "That code expired, so I didn't do it. Text the request again if you still want it.";
  }
  if (row.code !== code) {
    const attempts = row.attempts + 1;
    if (attempts >= MAX_CODE_ATTEMPTS) {
      await db.from("assistant_actions").update({ status: "cancelled", attempts, result: "too many wrong codes" }).eq("id", row.id);
      return "That code was wrong too many times, so I cancelled it. Nothing was sent or changed.";
    }
    await db.from("assistant_actions").update({ attempts }).eq("id", row.id);
    return `That code doesn't match. Check the last text from me and try again (${MAX_CODE_ATTEMPTS - attempts} ${MAX_CODE_ATTEMPTS - attempts === 1 ? "try" : "tries"} left).`;
  }

  // Claim it so a double text or a retry can never run it twice.
  const { data: claimed } = await db
    .from("assistant_actions")
    .update({ status: "done", done_at: now.toISOString() })
    .eq("id", row.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle();
  if (!claimed) return "That one's already been handled.";

  try {
    const result = await runAction(row.action);
    await db.from("assistant_actions").update({ result: result.slice(0, 1000) }).eq("id", row.id);
    return result;
  } catch (error) {
    const why = error instanceof Error ? error.message : "unknown error";
    console.error("[owner-assistant] action failed", why);
    await db.from("assistant_actions").update({ status: "failed", result: why.slice(0, 1000) }).eq("id", row.id);
    return row.action.kind === "move_booking"
      ? `I couldn't move it (${why.slice(0, 120)}). Nothing changed. You can move it in the Cal.com app.`
      : `I couldn't send that (${why.slice(0, 120)}). You can reply from /admin.`;
  }
}

async function runAction(action: PendingAction): Promise<string> {
  if (action.kind === "reply_to_lead") return replyToLead(action);
  return moveBooking(action);
}

async function replyToLead(action: Extract<PendingAction, { kind: "reply_to_lead" }>) {
  const db = getSupabaseAdmin()!;
  const { data } = await db
    .from("leads")
    .select("id, created_at, name, email, phone, message, source, stage, sms_consent, contact_id")
    .eq("id", action.leadId)
    .maybeSingle();
  const lead = data as Lead | null;
  if (!lead) throw new Error("that lead no longer exists");
  const r = await reachLead(lead, "inbox", action.body, `A message from ${site.shortName}`);
  if (!r.sent) throw new Error(REASONS[r.reason] ?? r.reason);
  // Answering a new lead means it's been contacted.
  if (lead.stage === "new") await db.from("leads").update({ stage: "contacted" }).eq("id", lead.id).eq("stage", "new");
  return `Sent to ${action.name}.`;
}

const REASONS: Record<string, string> = {
  opted_out: "they replied STOP to texts",
  monthly_cap: "this month's text limit is used up",
  not_configured: "texting isn't set up",
  no_contact: "no phone or email on file",
  invalid_number: "their number isn't valid",
};

/** Cal.com API v2: POST /v2/bookings/{uid}/reschedule. Cal.com then sends its BOOKING_RESCHEDULED webhook, which updates our copy and the reminders. */
export async function rescheduleOnCal(calUid: string, startIso: string) {
  const body: Record<string, string> = { start: startIso, reschedulingReason: "Moved by the owner" };
  if (process.env.CAL_OWNER_EMAIL) body.rescheduledBy = process.env.CAL_OWNER_EMAIL; // owner email = auto-confirmed
  const res = await fetch(`https://api.cal.com/v2/bookings/${encodeURIComponent(calUid)}/reschedule`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${process.env.CAL_API_KEY}`,
      "cal-api-version": "2026-02-25",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as { status?: string; data?: { uid?: string }; error?: { message?: string } };
  if (!res.ok || json.status !== "success") {
    throw new Error(json.error?.message?.slice(0, 160) || `Cal.com said ${res.status}`);
  }
  return json.data?.uid ?? null;
}

async function moveBooking(action: Extract<PendingAction, { kind: "move_booking" }>) {
  const db = getSupabaseAdmin()!;
  const { data } = await db.from("bookings").select("status, starts_at").eq("id", action.bookingId).maybeSingle();
  if (!data || data.status !== "booked") throw new Error("that booking was cancelled or already moved");
  if (new Date(data.starts_at as string).getTime() !== new Date(action.fromIso).getTime()) throw new Error("that booking's time changed since you asked");
  await rescheduleOnCal(action.calUid, action.toIso);

  let note = "";
  if (action.textCustomer && action.phone) {
    const r = await sendSms({ to: action.phone, body: fill(cfg.moveSms, { name: action.name, when: whenLabel(action.toIso) }), kind: "owner_move_notice" }).catch(
      () => ({ sent: false as const, reason: "error" }),
    );
    note = r.sent ? " I texted them the new time." : " I couldn't text them, but Cal.com emails them the change.";
  }
  return `Done: ${action.name} is now ${whenLabel(action.toIso)}.${note}`;
}
