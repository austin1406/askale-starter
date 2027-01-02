import { inngest } from "@/inngest/client";
import { afterHoursTextReply, aiTextReplyAvailable } from "@/lib/ai-chat";
import { formatWhen, isOpenAt, nextOpeningLabel } from "@/lib/hours";
import type { Booking } from "@/lib/leads";
import { sendEmail } from "@/lib/messaging/email";
import { sendSms, sentRecently } from "@/lib/messaging/sms";
import { toE164 } from "@/lib/phone";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { bookingLink, fill, hasReviewLink } from "@/lib/template";
import { automationEmail } from "@/emails/templates";
import { site } from "@/site.config";
import { getLead, reachLead, reportFailure } from "./shared";

/*
 * The $100-plan automation modules. Each one is switched on or off in site.config.ts
 * (site.modules.*.enabled) and checks that switch again right before it sends, so turning
 * a module off and redeploying also stops anything already waiting.
 * Every send happens inside step.run(), so a retry never texts anyone twice.
 */
const m = site.modules;

// ── 1. Instant lead reply + follow-up ─────────────────────────────────────────
export const leadReply = inngest.createFunction(
  { id: "module-lead-reply", triggers: [{ event: "lead/created" }], onFailure: reportFailure("module-lead-reply") },
  async ({ event, step }) => {
    if (!m.leadReply.enabled) return { skipped: "module off" };
    const leadId = (event.data as { leadId: string }).leadId;
    const lead = await step.run("load-lead", () => getLead(leadId));
    // Missed calls and texts get their own replies; this is for form and booking leads.
    if (!lead || lead.source === "missed_call" || lead.source === "sms") return { skipped: "not a form lead" };

    // Form leads already get an email confirmation, so the instant reply is a text.
    if (lead.phone && lead.sms_consent) {
      await step.run("instant-reply", () =>
        sendSms({ to: lead.phone!, body: fill(m.leadReply.sms, { name: lead.name }), kind: "lead_reply", leadId }),
      );
    }

    await step.sleep("wait-for-follow-up", `${m.leadReply.followUpAfterDays}d`);

    return step.run("follow-up", async () => {
      const fresh = await getLead(leadId);
      if (!m.leadReply.enabled || !fresh || fresh.stage !== "new") return { skipped: "already handled" };
      const text = fill(m.leadReply.followUpSms, { name: fresh.name, link: bookingLink() });
      return reachLead(fresh, "lead_follow_up", text, `Following up from ${site.shortName}`);
    });
  },
);

// ── 2. Booking reminders ──────────────────────────────────────────────────────
export const bookingReminder = inngest.createFunction(
  { id: "module-booking-reminder", triggers: [{ event: "booking/created" }], onFailure: reportFailure("module-booking-reminder") },
  async ({ event, step }) => {
    if (!m.bookingReminders.enabled) return { skipped: "module off" };
    const { bookingId, startsAt } = event.data as { bookingId: string; startsAt: string };
    const remindAt = new Date(new Date(startsAt).getTime() - m.bookingReminders.hoursBefore * 3600_000);
    if (remindAt.getTime() > Date.now()) await step.sleepUntil("wait-until-reminder", remindAt);

    return step.run("send-reminder", async () => {
      if (!m.bookingReminders.enabled) return { skipped: "module off" };
      const { data } = (await getSupabaseAdmin()
        ?.from("bookings")
        .select("id, title, name, email, phone, starts_at, status")
        .eq("id", bookingId)
        .maybeSingle()) ?? { data: null };
      const b = data as Booking | null;
      // Cancelled, rescheduled (a new booking event covers the new time) or already started: skip.
      if (!b || b.status !== "booked" || new Date(b.starts_at).getTime() !== new Date(startsAt).getTime()) {
        return { skipped: "booking changed" };
      }
      if (new Date(b.starts_at).getTime() < Date.now()) return { skipped: "already started" };
      const text = fill(m.bookingReminders.sms, { name: b.name, when: formatWhen(b.starts_at), link: bookingLink() });
      // The customer gave this number to book, so an appointment reminder text is expected.
      if (b.phone) {
        const r = await sendSms({ to: b.phone, body: text, kind: "booking_reminder" });
        if (r.sent || r.reason !== "not_configured") return r;
      }
      if (b.email) {
        return sendEmail({ to: b.email, subject: `Reminder: your appointment with ${site.shortName}`, html: automationEmail(text), kind: "booking_reminder" });
      }
      return { skipped: "no contact" };
    });
  },
);

// ── 3. Review requests, 4. rebooking reminders, 5. referral ask (all after a job moves to Done) ──
function afterJob(id: string, kind: string, mod: { enabled: boolean; sms: string }, delay: string, link: () => string, subject: string) {
  return inngest.createFunction(
    { id, triggers: [{ event: "job/completed" }], onFailure: reportFailure(id) },
    async ({ event, step }) => {
      if (!mod.enabled) return { skipped: "module off" };
      const leadId = (event.data as { leadId: string }).leadId;
      await step.sleep("wait", delay);
      return step.run("send", async () => {
        const lead = await getLead(leadId);
        if (!mod.enabled || !lead || lead.stage !== "completed") return { skipped: "lead changed" };
        const url = link();
        if (!url) return { skipped: "link not set up" };
        if (lead.phone && (await sentRecently(toE164(lead.phone) ?? lead.phone, kind, 24 * 30))) return { skipped: "sent recently" };
        return reachLead(lead, kind, fill(mod.sms, { name: lead.name, link: url }), subject);
      });
    },
  );
}

export const reviewRequest = afterJob(
  "module-review-request",
  "review_request",
  m.reviewRequests,
  `${m.reviewRequests.delayHours}h`,
  () => (hasReviewLink() ? site.googleReviewUrl : ""),
  `How did we do? A quick favor from ${site.shortName}`,
);
export const rebookingReminder = afterJob(
  "module-rebooking-reminder",
  "rebooking_reminder",
  m.rebookingReminders,
  `${m.rebookingReminders.afterDays}d`,
  bookingLink,
  `Time for your next visit with ${site.shortName}?`,
);
export const referralAsk = afterJob(
  "module-referral-ask",
  "referral_ask",
  m.referralAsk,
  `${m.referralAsk.afterDays}d`,
  () => site.url,
  `Know someone who needs ${site.shortName}?`,
);

// ── 6. Missed-call text-back ──────────────────────────────────────────────────
export const missedCallTextBack = inngest.createFunction(
  { id: "module-missed-call", triggers: [{ event: "call/missed" }], onFailure: reportFailure("module-missed-call") },
  async ({ event, step }) => {
    if (!m.missedCallTextBack.enabled) return { skipped: "module off" };
    const from = toE164((event.data as { from: string }).from);
    if (!from) return { skipped: "no caller id" };
    // One text-back per caller per 12 hours, however many times they ring.
    if (await step.run("check-recent", () => sentRecently(from, "missed_call", 12))) return { skipped: "texted recently" };

    const saved = await step.run("save-lead", async () => {
      const db = getSupabaseAdmin();
      if (!db) return { id: null, created: false };
      const { data: existing } = await db
        .from("leads")
        .select("id")
        .eq("phone", from)
        .neq("stage", "lost")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (existing) return { id: existing.id as string, created: false };
      const { data } = await db.from("leads").insert({ phone: from, source: "missed_call", message: "Missed call" }).select("id").single();
      return { id: (data?.id as string | undefined) ?? null, created: Boolean(data) };
    });
    const leadId = saved.id;
    if (saved.created && leadId) await step.sendEvent("announce-lead", { name: "lead/created", data: { leadId } });

    return step.run("text-back", () =>
      sendSms({ to: from, body: fill(m.missedCallTextBack.sms), kind: "missed_call", leadId }),
    );
  },
);

// ── 7. After-hours reply: AI answer when the Claude key is set, else the fixed text ──
export const afterHoursReply = inngest.createFunction(
  { id: "module-after-hours-reply", triggers: [{ event: "sms/received" }], onFailure: reportFailure("module-after-hours-reply") },
  async ({ event, step }) => {
    if (!m.afterHoursReply.enabled) return { skipped: "module off" };
    const { from, body, leadId } = event.data as { from: string; body: string; leadId: string | null };
    const at = new Date(event.ts ?? Date.now());
    if (isOpenAt(at)) return { skipped: "open now" };
    if (await step.run("check-recent", () => sentRecently(from, "after_hours", 12))) return { skipped: "replied recently" };
    // A failed or refused AI call falls back to the fixed text, so the customer always hears back.
    const text = await step.run("write-reply", async () => {
      if (!aiTextReplyAvailable()) return fill(m.afterHoursReply.sms);
      try {
        return (await afterHoursTextReply(body, nextOpeningLabel(at))) ?? fill(m.afterHoursReply.sms);
      } catch (error) {
        console.warn("[after-hours] AI reply failed; sending the fixed text.", error);
        return fill(m.afterHoursReply.sms);
      }
    });
    return step.run("reply", () => sendSms({ to: from, body: text, kind: "after_hours", leadId }));
  },
);

// ── 8. AI chat: not a background job. It answers in the request (src/app/api/chat, src/lib/ai-chat.ts). ──

export const automationFunctions = [
  leadReply,
  bookingReminder,
  reviewRequest,
  rebookingReminder,
  referralAsk,
  missedCallTextBack,
  afterHoursReply,
];
