import "server-only";

import { hasTwilio, smsTestMode } from "@/lib/env";
import { localMonth, zonedTime } from "@/lib/hours";
import { toE164 } from "@/lib/phone";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { site } from "@/site.config";

export type SendResult = { sent: true; id: string } | { sent: false; reason: string };

/**
 * First moment of the current month in the business's time zone, for the monthly text cap. Same
 * month boundary as the monthly report, so "texts used" there matches what the cap counted.
 */
export function monthStart(now = new Date()) {
  return zonedTime(`${localMonth(now)}-01`, "00:00").toISOString();
}

/** Texts that don't count toward smsMonthlyCap: the text assistant's replies to the owner, if switched off there. */
const uncappedKinds = () => (site.modules.textAssistant.countsTowardTextCap ? [] : ["owner_assistant"]);

/** Texts sent so far this month (all modules) that count toward the cap. */
export async function smsSentThisMonth() {
  const db = getSupabaseAdmin();
  if (!db) return 0;
  let query = db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("channel", "sms")
    .eq("direction", "outbound")
    .eq("status", "sent")
    .gte("created_at", monthStart());
  const skip = uncappedKinds();
  if (skip.length) query = query.not("kind", "in", `(${skip.join(",")})`);
  const { count } = await query;
  return count ?? 0;
}

export async function isOptedOut(phone: string) {
  const db = getSupabaseAdmin();
  if (!db) return false;
  const { data } = await db.from("sms_opt_outs").select("phone").eq("phone", phone).maybeSingle();
  return Boolean(data);
}

/** Has this number already had a text of this kind recently? Stops double texts. */
export async function sentRecently(phone: string, kind: string, hours: number) {
  const db = getSupabaseAdmin();
  if (!db) return false;
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const { count } = await db
    .from("messages")
    .select("id", { count: "exact", head: true })
    .eq("to_address", phone)
    .eq("kind", kind)
    .gte("created_at", since);
  return (count ?? 0) > 0;
}

/**
 * Sends one text through Twilio and logs it in public.messages.
 * Skips (never throws) when Twilio isn't set up, the number opted out, or the monthly cap is hit.
 * Throws on a Twilio error so the background job retries.
 * Call it inside an Inngest step.run() so a retry never sends the same text twice.
 */
export async function sendSms(opts: {
  to: string;
  body: string;
  kind: string;
  leadId?: string | null;
  /** Skip the monthly cap check (only for texts that don't count toward it, see uncappedKinds). */
  ignoreCap?: boolean;
}): Promise<SendResult> {
  const to = toE164(opts.to);
  if (!to) return { sent: false, reason: "invalid_number" };
  const testMode = smsTestMode();
  if (!hasTwilio() && !testMode) {
    console.warn(`[sms] Twilio not configured; skipped ${opts.kind} text.`);
    return { sent: false, reason: "not_configured" };
  }
  if (await isOptedOut(to)) return { sent: false, reason: "opted_out" };
  if (!opts.ignoreCap && (await smsSentThisMonth()) >= site.smsMonthlyCap) {
    console.warn(`[sms] Monthly cap of ${site.smsMonthlyCap} texts reached; skipped ${opts.kind}.`);
    return { sent: false, reason: "monthly_cap" };
  }

  if (testMode) return logTestText(to, opts);

  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const from = process.env.TWILIO_PHONE_NUMBER!;
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: to, From: from, Body: opts.body.slice(0, 1000) }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
  if (!res.ok || !data.sid) {
    // 21610 = the recipient replied STOP. Remember it and don't retry.
    if (data.code === 21610) {
      await getSupabaseAdmin()?.from("sms_opt_outs").upsert({ phone: to });
      return { sent: false, reason: "opted_out" };
    }
    throw new Error(`Twilio error ${res.status}: ${data.message ?? "unknown"}`);
  }

  await getSupabaseAdmin()
    ?.from("messages")
    .insert({
      lead_id: opts.leadId ?? null,
      channel: "sms",
      direction: "outbound",
      kind: opts.kind,
      to_address: to,
      from_address: from,
      body: opts.body.slice(0, 2000),
      provider_id: data.sid,
    });
  return { sent: true, id: data.sid };
}

/** SMS_TEST_MODE: log the text as if Twilio had sent it (same row in public.messages), but send nothing. */
async function logTestText(to: string, opts: { body: string; kind: string; leadId?: string | null }): Promise<SendResult> {
  const from = process.env.TWILIO_PHONE_NUMBER || "+15555550100";
  const id = `test-${crypto.randomUUID()}`;
  console.info(`[sms test] ${opts.kind} to ${to}:\n${opts.body}`);
  await getSupabaseAdmin()
    ?.from("messages")
    .insert({
      lead_id: opts.leadId ?? null,
      channel: "sms",
      direction: "outbound",
      kind: opts.kind,
      to_address: to,
      from_address: from,
      body: opts.body.slice(0, 2000),
      provider_id: id,
    });
  return { sent: true, id };
}
