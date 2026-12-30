import "server-only";
import { Resend } from "resend";

import { hasResend } from "@/lib/env";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import type { SendResult } from "./sms";

/**
 * Sends one email through Resend and logs it in public.messages.
 * Skips when Resend isn't configured; throws on a Resend error so the background job retries.
 */
export async function sendEmail(opts: {
  to: string;
  subject: string;
  html: string;
  kind: string;
  replyTo?: string;
  /** Hidden copy, e.g. Askale on the monthly report. */
  bcc?: string;
  leadId?: string | null;
  /** What to save in the messages log. Defaults to the subject. */
  logBody?: string;
}): Promise<SendResult> {
  if (!hasResend()) {
    console.warn(`[email] Resend not configured; skipped ${opts.kind} email.`);
    return { sent: false, reason: "not_configured" };
  }
  const resend = new Resend(process.env.RESEND_API_KEY);
  const from = process.env.CONTACT_FROM_EMAIL!;
  const { data, error } = await resend.emails.send({
    from,
    to: opts.to,
    subject: opts.subject,
    html: opts.html,
    replyTo: opts.replyTo,
    bcc: opts.bcc,
  });
  if (error || !data) throw new Error(`Resend error: ${error?.message ?? "unknown"}`);

  await getSupabaseAdmin()
    ?.from("messages")
    .insert({
      lead_id: opts.leadId ?? null,
      channel: "email",
      direction: "outbound",
      kind: opts.kind,
      to_address: opts.to,
      from_address: from,
      body: (opts.logBody ?? opts.subject).slice(0, 2000),
      provider_id: data.id,
    });
  return { sent: true, id: data.id };
}
