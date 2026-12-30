import { Inngest } from "inngest";

import { hasInngest } from "@/lib/env";
import { site } from "@/site.config";

/**
 * Every background event the site sends. Modules in src/modules/ listen for these.
 *   lead/created   a new lead was saved (form, missed call, booking, text)
 *   booking/created a Cal.com booking came in (or was rescheduled)
 *   job/completed  staff moved a job to Done on the /admin pipeline
 *   call/missed    a call to the Twilio number wasn't answered
 *   sms/received   someone texted the Twilio number
 *   owner/text     the owner texted the Twilio number from their own phone (text assistant)
 *   crm/message.send  staff sent a text or email from a customer's page (inbox)
 *   crm/quote.send    staff emailed a quote
 *   crm/quote.invoice staff turned a quote into a Stripe invoice
 *   crm/quote.void    staff cancelled a quote that has a Stripe invoice
 */
export type SiteEvent =
  | { name: "lead/created"; data: { leadId: string } }
  | { name: "booking/created"; data: { bookingId: string; startsAt: string } }
  | { name: "job/completed"; data: { leadId: string } }
  | { name: "call/missed"; data: { from: string; callSid: string } }
  | { name: "sms/received"; data: { from: string; body: string; leadId: string | null } }
  | { name: "owner/text"; data: { from: string; body: string } }
  | { name: "crm/message.send"; data: { contactId: string; channel: "sms" | "email"; body: string; subject?: string } }
  | { name: "crm/quote.send"; data: { quoteId: string } }
  | { name: "crm/quote.invoice"; data: { quoteId: string } }
  | { name: "crm/quote.void"; data: { quoteId: string } };

// The id is the app name in Inngest: one app per client site, all in Askale's Inngest account.
export const inngest = new Inngest({ id: site.slug });

/** Sends an event when Inngest is set up; otherwise logs and returns false (automations stay off). */
export async function sendEvent(event: SiteEvent) {
  if (!hasInngest()) {
    console.warn(`[inngest] not configured; dropped ${event.name}.`);
    return false;
  }
  await inngest.send(event);
  return true;
}
