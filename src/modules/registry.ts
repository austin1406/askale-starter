import { site, type ModuleId } from "@/site.config";

/**
 * What each automation module does and which keys it needs. Shown on /admin so you can
 * see at a glance what's on for this client. Switch modules in site.config.ts.
 */
export const MODULES: { id: ModuleId; name: string; what: string; needs: string[]; planned?: boolean }[] = [
  { id: "leadReply", name: "Instant lead reply + follow-up", what: `Texts new leads right away, then follows up after ${site.modules.leadReply.followUpAfterDays} days if they're still "New".`, needs: ["TWILIO_ACCOUNT_SID", "INNGEST_EVENT_KEY"] },
  { id: "bookingReminders", name: "Booking reminders", what: `Texts customers ${site.modules.bookingReminders.hoursBefore} hours before a Cal.com booking.`, needs: ["CAL_WEBHOOK_SECRET", "TWILIO_ACCOUNT_SID", "INNGEST_EVENT_KEY"] },
  { id: "reviewRequests", name: "Review requests", what: `Asks for a Google review ${site.modules.reviewRequests.delayHours} hours after a lead is marked "Job done".`, needs: ["INNGEST_EVENT_KEY"] },
  { id: "missedCallTextBack", name: "Missed-call text-back", what: "Texts anyone whose call to the business number wasn't answered.", needs: ["TWILIO_ACCOUNT_SID", "TWILIO_FORWARD_TO", "INNGEST_EVENT_KEY"] },
  { id: "afterHoursReply", name: "After-hours reply", what: "Replies to texts that arrive outside business hours (fixed text; AI reply planned).", needs: ["TWILIO_ACCOUNT_SID", "INNGEST_EVENT_KEY"] },
  { id: "rebookingReminders", name: "Rebooking reminders", what: `Invites customers back ${site.modules.rebookingReminders.afterDays} days after a job.`, needs: ["INNGEST_EVENT_KEY"] },
  { id: "referralAsk", name: "Referral ask", what: `Asks happy customers for referrals ${site.modules.referralAsk.afterDays} days after a job.`, needs: ["INNGEST_EVENT_KEY"] },
  { id: "aiChat", name: "AI chat", what: "Answers common questions on the website. Not built yet.", needs: ["ANTHROPIC_API_KEY"], planned: true },
];
