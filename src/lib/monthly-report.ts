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
    reviewRequests: shown(m.reviewRequests.enabled, count(["review_request"])),
    missedCallsCaught: shown(m.missedCallTextBack.enabled, count(["missed_call"])),
    autoReplies: shown(m.leadReply.enabled || m.afterHoursReply.enabled, count(["lead_reply", "lead_follow_up", "after_hours"])),
    textsSent: shown(smsOn, textsSent),
    chatMessages: site.modules.aiChat.enabled ? chatMessages : null,
  };
}
