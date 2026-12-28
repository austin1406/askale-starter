import "server-only";
import * as Sentry from "@sentry/nextjs";

import { automationEmail } from "@/emails/templates";
import type { Lead } from "@/lib/leads";
import { sendEmail } from "@/lib/messaging/email";
import { sendSms, type SendResult } from "@/lib/messaging/sms";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { site } from "@/site.config";

/** After every retry has failed: report it to Sentry so it shows on /admin and emails Askale. */
export function reportFailure(job: string) {
  return async ({ error }: { error: unknown }) => {
    Sentry.captureException(error, { tags: { job, site: site.name } });
    await Sentry.flush(2000);
  };
}

export async function getLead(id: string): Promise<Lead | null> {
  const db = getSupabaseAdmin();
  if (!db) return null;
  const { data } = await db
    .from("leads")
    .select("id, created_at, name, email, phone, message, source, stage, sms_consent, contact_id")
    .eq("id", id)
    .maybeSingle();
  return (data as Lead | null) ?? null;
}

/**
 * Texting needs permission: the person ticked the SMS box on the form, or they
 * started the conversation by calling or texting the business number.
 */
export function canText(lead: Pick<Lead, "phone" | "sms_consent" | "source">) {
  return Boolean(lead.phone) && (lead.sms_consent || lead.source === "missed_call" || lead.source === "sms");
}

/** Text the lead if allowed, otherwise email them the same words. */
export async function reachLead(
  lead: Lead,
  kind: string,
  text: string,
  subject: string,
): Promise<SendResult> {
  if (canText(lead)) {
    const r = await sendSms({ to: lead.phone!, body: text, kind, leadId: lead.id });
    if (r.sent || r.reason !== "not_configured") return r;
  }
  if (lead.email) {
    return sendEmail({ to: lead.email, subject, html: automationEmail(text), kind, leadId: lead.id });
  }
  return { sent: false, reason: "no_contact" };
}

/** Where a lead lives in /admin: its customer page when linked, otherwise the dashboard. */
export function leadAdminUrl(lead: Pick<Lead, "contact_id">) {
  return lead.contact_id ? `${site.url}/admin/contacts/${lead.contact_id}` : `${site.url}/admin`;
}
