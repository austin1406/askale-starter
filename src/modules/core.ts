import { contactConfirmationEmail, inboundTextEmail, newLeadEmail } from "@/emails/templates";
import { inngest } from "@/inngest/client";
import { sendEmail } from "@/lib/messaging/email";
import { getLead, reportFailure } from "./shared";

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

export const coreFunctions = [notifyNewLead, forwardInboundText];
