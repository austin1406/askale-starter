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
 */
export type SiteEvent =
  | { name: "lead/created"; data: { leadId: string } }
  | { name: "booking/created"; data: { bookingId: string; startsAt: string } }
  | { name: "job/completed"; data: { leadId: string } }
  | { name: "call/missed"; data: { from: string; callSid: string } }
  | { name: "sms/received"; data: { from: string; body: string; leadId: string | null } };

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
