import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

import { chatMessagesInMonth, localMonth } from "@/lib/ai-chat";
import { SOURCE_LABELS } from "@/lib/leads";
import { site } from "@/site.config";

export type MonthlyReport = {
  month: string; // "YYYY-MM"
  label: string; // "November 2026"
  leads: number;
  leadsPrevMonth: number;
  leadsBySource: { label: string; count: number }[];
  jobsDone: number;
  revenueCents: number | null; // null when no job had an amount
  // Automation lines are null when the module is off and nothing was sent, so a website-only
  // client's report shows only what applies to them.
  bookings: number | null;
  reviewRequests: number | null;
  missedCallsCaught: number | null;
  autoReplies: number | null; // instant lead replies + follow-ups + after-hours replies
  textsSent: number | null;
  chatMessages: number | null; // null when AI chat is off
  sinceLaunch: SinceLaunch | null; // null until site.results.launchedOn is set
};

export type SinceLaunch = {
  month: number; // 1 = the month the site went live
  partial: boolean; // went live after the 1st, so month 1 is short
  launchedOn: string; // "Jan 15, 2027"
  rows: { label: string; before: string; now: string; note?: string }[];
};

/** The month before `now`, as "YYYY-MM" in the business's time zone. */
export function previousMonth(now = new Date()) {
  const [y, m] = localMonth(now).split("-").map(Number);
  const prev = m === 1 ? [y - 1, 12] : [y, m - 1];
  return `${prev[0]}-${String(prev[1]).padStart(2, "0")}`;
}

function monthBefore(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
}

const label = (month: string) =>
  new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T00:00:00Z`));

/**
 * Counts for one month. Reads a little either side of the month in UTC and keeps only rows that
 * fall inside it in the business's own time zone, so a lead at 11 PM on the 31st counts right.
 */
export async function buildMonthlyReport(db: SupabaseClient, month: string): Promise<MonthlyReport> {
  const prev = monthBefore(month);
  const from = new Date(`${prev}-01T00:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 1);
  const to = new Date(`${month}-01T00:00:00Z`);
  to.setUTCMonth(to.getUTCMonth() + 1);
  to.setUTCDate(to.getUTCDate() + 1);
  const [fromIso, toIso] = [from.toISOString(), to.toISOString()];

  const [leadsRes, doneRes, bookingsRes, msgsRes, chatMessages] = await Promise.all([
    db.from("leads").select("created_at, source").gte("created_at", fromIso).lt("created_at", toIso).limit(10000),
    db.from("leads").select("completed_at, amount_cents").eq("stage", "completed").gte("completed_at", fromIso).lt("completed_at", toIso).limit(10000),
    db.from("bookings").select("created_at").neq("status", "cancelled").gte("created_at", fromIso).lt("created_at", toIso).limit(10000),
    db
      .from("messages")
      .select("created_at, kind, channel")
      .eq("direction", "outbound")
      .eq("status", "sent")
      .gte("created_at", fromIso)
      .lt("created_at", toIso)
      .limit(20000),
    chatMessagesInMonth(month).catch(() => null),
  ]);
  for (const r of [leadsRes, doneRes, bookingsRes, msgsRes]) if (r.error) throw new Error(r.error.message);

  const inMonth = (iso: string | null | undefined, m = month) => !!iso && localMonth(new Date(iso)) === m;
  const leadRows = (leadsRes.data ?? []) as { created_at: string; source: string }[];
  const leads = leadRows.filter((l) => inMonth(l.created_at));
  const done = ((doneRes.data ?? []) as { completed_at: string | null; amount_cents: number | null }[]).filter((l) => inMonth(l.completed_at));
  const msgs = ((msgsRes.data ?? []) as { created_at: string; kind: string; channel: string }[]).filter((x) => inMonth(x.created_at));
  const count = (kinds: string[]) => msgs.filter((x) => kinds.includes(x.kind)).length;

  const bySource = new Map<string, number>();
  for (const l of leads) bySource.set(l.source, (bySource.get(l.source) ?? 0) + 1);
  const m = site.modules;
  /** The count, or null when the module is off and the count is 0 (nothing to report). */
  const shown = (on: boolean, n: number) => (on || n > 0 ? n : null);
  const bookings = ((bookingsRes.data ?? []) as { created_at: string }[]).filter((x) => inMonth(x.created_at)).length;
  const textsSent = msgs.filter((x) => x.channel === "sms").length;
  const smsOn = [m.leadReply, m.bookingReminders, m.reviewRequests, m.missedCallTextBack, m.afterHoursReply, m.rebookingReminders, m.referralAsk].some((x) => x.enabled);

  const priced = done.filter((d) => d.amount_cents != null);
  const missedCallsCaught = shown(m.missedCallTextBack.enabled, count(["missed_call"]));
  const reviewRequests = shown(m.reviewRequests.enabled, count(["review_request"]));
  const reminders = shown(m.bookingReminders.enabled, count(["booking_reminder"]));

  return {
    month,
    label: label(month),
    leads: leads.length,
    leadsPrevMonth: leadRows.filter((l) => inMonth(l.created_at, prev)).length,
    leadsBySource: [...bySource.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([source, n]) => ({ label: SOURCE_LABELS[source] ?? source, count: n })),
    jobsDone: done.length,
    revenueCents: priced.length ? priced.reduce((sum, d) => sum + d.amount_cents!, 0) : null,
    bookings: shown(Boolean(site.calLink) || m.bookingReminders.enabled, bookings),
    reviewRequests,
    missedCallsCaught,
    autoReplies: shown(m.leadReply.enabled || m.afterHoursReply.enabled, count(["lead_reply", "lead_follow_up", "after_hours"])),
    textsSent: shown(smsOn, textsSent),
    chatMessages: site.modules.aiChat.enabled ? chatMessages : null,
    sinceLaunch: sinceLaunch(month, { leads: leads.length, missedCallsCaught, reviewRequests, reminders }),
  };
}

const n = (x: number) => x.toLocaleString("en-US");
const plural = (x: number, one: string, many = `${one}s`) => `${n(x)} ${x === 1 ? one : many}`;
const shortDate = (ymd: string, year = false) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(year && { year: "numeric" }), timeZone: "UTC" }).format(
    new Date(`${ymd}T12:00:00Z`),
  );
const reviews = (count: number, rating: number | null | undefined) => `${plural(count, "review")}${rating != null ? ` (${rating.toFixed(1)}★)` : ""}`;

/**
 * Before-and-after lines for the report, from the owner's pre-launch numbers in site.results.
 * Only questions that were answered get a line. "Before" figures are the owner's own estimates,
 * so the wording stays "since we launched" and never claims the site caused the change.
 */
export function sinceLaunch(
  month: string,
  now: { leads: number; missedCallsCaught: number | null; reviewRequests: number | null; reminders: number | null },
): SinceLaunch | null {
  const r = site.results;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(r.launchedOn)) return null;
  const [ly, lm, ld] = r.launchedOn.split("-").map(Number);
  // A typo like "2027-13-05" or "2027-02-30" would print a wrong date; leave the section out instead.
  if (new Date(Date.UTC(ly, lm - 1, ld)).toISOString().slice(0, 10) !== r.launchedOn) return null;
  const [y, mo] = month.split("-").map(Number);
  const monthNo = (y - ly) * 12 + (mo - lm) + 1;
  if (monthNo < 1) return null;

  const b = r.before;
  const latest = (key: "googleReviews" | "noShowsPerMonth") =>
    [...r.checkIns].filter((c) => c[key] != null).sort((a, c) => c.on.localeCompare(a.on))[0];
  const rows: SinceLaunch["rows"] = [];

  if (b.leadsPerMonth != null) {
    const diff = now.leads - b.leadsPerMonth;
    rows.push({
      label: "Leads",
      before: `about ${n(b.leadsPerMonth)} a month`,
      now: `${n(now.leads)} last month`,
      note: diff === 0 ? "about the same" : `${n(Math.abs(diff))} ${diff > 0 ? "more" : "fewer"} than before`,
    });
  }
  if (b.missedCallsPerWeek != null && now.missedCallsCaught != null) {
    rows.push({
      label: "Missed calls",
      before: `about ${n(b.missedCallsPerWeek)} a week went unanswered`,
      now: `${plural(now.missedCallsCaught, "missed call")} got a text back right away`,
    });
  }
  if (b.googleReviews != null) {
    const c = latest("googleReviews");
    const gained = c ? c.googleReviews! - b.googleReviews : 0;
    rows.push({
      label: "Google reviews",
      before: reviews(b.googleReviews, b.googleRating),
      now: c ? `${reviews(c.googleReviews!, c.googleRating)} on ${shortDate(c.on)}` : "updated at your next check-in",
      note: [
        c && gained > 0 ? `${n(gained)} new since launch` : null,
        now.reviewRequests != null ? `${plural(now.reviewRequests, "review request")} sent last month` : null,
      ]
        .filter(Boolean)
        .join(" · ") || undefined,
    });
  }
  if (b.noShowsPerMonth != null) {
    const c = latest("noShowsPerMonth");
    rows.push({
      label: "No-shows",
      before: `about ${n(b.noShowsPerMonth)} a month`,
      now: c ? `about ${n(c.noShowsPerMonth!)} a month (as of ${shortDate(c.on)})` : "updated at your next check-in",
      note: now.reminders != null ? `${plural(now.reminders, "reminder")} sent last month` : undefined,
    });
  }
  if (rows.length === 0) return null;
  return { month: monthNo, partial: monthNo === 1 && ld > 1, launchedOn: shortDate(r.launchedOn, true), rows };
}
