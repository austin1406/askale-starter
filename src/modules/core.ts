import { contactConfirmationEmail, inboundTextEmail, newLeadEmail, newLeadOwnerText, staleLeadEmail } from "@/emails/templates";
import { inngest } from "@/inngest/client";
import { hasTwilio } from "@/lib/env";
import { nextOpening } from "@/lib/hours";
import { sendEmail } from "@/lib/messaging/email";
import { sendSms } from "@/lib/messaging/sms";
import { site } from "@/site.config";
import { getLead, leadAdminUrl, reportFailure } from "./shared";

/**
 * Always on (not a paid module): email the business about every new lead and send a form
 * visitor a confirmation. Runs in the background with retries, never inside the request.
 */
export const notifyNewLead = inngest.createFunction(
  { id: "core-notify-new-lead", triggers: [{ event: "lead/created" }], onFailure: reportFailure("core-notify-new-lead") },
  async ({ event, step }) => {
    const lead = await step.run("load-lead", () => getLead((event.data as { leadId: string }).leadId));
    if (!lead) return { skipped: "lead not found" };

    const to = process.env.CONTACT_TO_EMAIL;
    if (to) {
      await step.run("notify-business", () =>
        sendEmail({ to, ...newLeadEmail(lead), kind: "new_lead_alert", replyTo: lead.email ?? undefined, leadId: lead.id }),
      );
    }
    if (lead.source === "website_form" && lead.email) {
      await step.run("confirm-visitor", () =>
        sendEmail({ to: lead.email!, ...contactConfirmationEmail(lead), kind: "form_confirmation", leadId: lead.id }),
      );
    }
  },
);

/**
 * Owner alert (site.ownerAlerts.newLeadText): a text to the owner's phone for every new lead,
 * so they can call back in minutes. Needs Twilio; counts toward the monthly text cap.
 */
export const textOwnerNewLead = inngest.createFunction(
  { id: "core-text-owner-new-lead", triggers: [{ event: "lead/created" }], onFailure: reportFailure("core-text-owner-new-lead") },
  async ({ event, step }) => {
    const to = process.env.OWNER_ALERT_PHONE || process.env.TWILIO_FORWARD_TO;
    if (!site.ownerAlerts.newLeadText || !to || !hasTwilio()) return { skipped: "owner text off" };
    const lead = await step.run("load-lead", () => getLead((event.data as { leadId: string }).leadId));
    if (!lead) return { skipped: "lead not found" };
    // Logged without the lead id: it's a note to the owner, not part of the customer's conversation.
    return step.run("text-owner", () =>
      sendSms({ to, body: newLeadOwnerText(lead, leadAdminUrl(lead)), kind: "owner_alert" }),
    );
  },
);

/**
 * Owner alert (site.ownerAlerts.staleLeadHours): if a lead is still "New" that many hours after it
 * came in, email the business once. Hours count from opening time, so night leads nudge next morning.
 */
export const nudgeStaleLead = inngest.createFunction(
  { id: "core-nudge-stale-lead", triggers: [{ event: "lead/created" }], onFailure: reportFailure("core-nudge-stale-lead") },
  async ({ event, step }) => {
    const hours = site.ownerAlerts.staleLeadHours;
    const to = process.env.CONTACT_TO_EMAIL;
    if (!hours || !to) return { skipped: "nudge off" };
    const leadId = (event.data as { leadId: string }).leadId;
    const createdAt = new Date(event.ts ?? Date.now());
    const due = await step.run("when", () => {
      const open = nextOpening(createdAt) ?? createdAt;
      const after = new Date(open.getTime() + hours * 3600_000);
      // Lands after closing? Then first thing at the next opening instead.
      return (nextOpening(after) ?? after).toISOString();
    });
    await step.sleepUntil("wait", due);
    const lead = await step.run("check-lead", () => getLead(leadId));
    if (!lead || lead.stage !== "new") return { skipped: "already handled" };
    const waited = new Intl.DateTimeFormat("en-US", { timeZone: site.timeZone, weekday: "short", hour: "numeric", minute: "2-digit" }).format(createdAt);
    const email = staleLeadEmail(lead, `on ${waited}`, leadAdminUrl(lead));
    return step.run("nudge", () => sendEmail({ to, ...email, kind: "stale_lead" }));
  },
);

/** Always on: forward every text sent to the business number to the owner's inbox. */
export const forwardInboundText = inngest.createFunction(
  { id: "core-forward-inbound-text", triggers: [{ event: "sms/received" }], onFailure: reportFailure("core-forward-inbound-text") },
  async ({ event, step }) => {
    const to = process.env.CONTACT_TO_EMAIL;
    if (!to) return { skipped: "CONTACT_TO_EMAIL not set" };
    const { from, body } = event.data as { from: string; body: string };
    await step.run("forward", () => sendEmail({ to, ...inboundTextEmail(from, body), kind: "inbound_forward" }));
  },
);

export const coreFunctions = [notifyNewLead, textOwnerNewLead, nudgeStaleLead, forwardInboundText];
