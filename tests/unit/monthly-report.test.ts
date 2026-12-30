import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/ai-chat", async () => ({
  ...(await vi.importActual<typeof import("@/lib/hours")>("@/lib/hours")),
  chatMessagesInMonth: vi.fn(async () => 42),
}));

import { buildMonthlyReport, previousMonth, sinceLaunch } from "@/lib/monthly-report";

import { fakeDb } from "./fake-db";
import { at, cfg } from "./helpers";

const db = (t: Parameters<typeof fakeDb>[0], o?: Parameters<typeof fakeDb>[1]) => fakeDb(t, o) as unknown as SupabaseClient;
const iso = (local: string, off = -6) => at(local, off).toISOString();
const sms = (local: string, kind: string, extra = {}) => ({ created_at: iso(local), kind, channel: "sms", direction: "outbound", status: "sent", ...extra });

describe("previousMonth", () => {
  it("is last month in Dallas time, including across the new year", () => {
    expect(previousMonth(at("2027-01-01 08:00"))).toBe("2026-12");
    expect(previousMonth(at("2026-12-01 08:00"))).toBe("2026-11");
  });
  it("uses the Dallas date, not UTC (Dec 1 at 1 AM UTC is still Nov 30 in Dallas)", () => {
    expect(previousMonth(new Date("2026-12-01T01:00:00Z"))).toBe("2026-10");
  });
});

describe("buildMonthlyReport", () => {
  it("counts an empty month as zeros, not errors", async () => {
    const r = await buildMonthlyReport(db({}), "2026-12");
    expect(r).toMatchObject({ month: "2026-12", label: "December 2026", leads: 0, leadsPrevMonth: 0, jobsDone: 0, revenueCents: null, leadsBySource: [] });
  });

  it("counts leads by Dallas month: 11 PM on the 31st is that month, midnight on the 1st is the next", async () => {
    const r = await buildMonthlyReport(
      db({
        leads: [
          { created_at: iso("2026-11-30 23:59"), source: "website_form" }, // Nov
          { created_at: iso("2026-12-01 00:00"), source: "website_form" }, // Dec
          { created_at: iso("2026-12-31 23:00"), source: "sms" }, // Dec (Jan 1 in UTC)
          { created_at: iso("2027-01-01 00:00"), source: "sms" }, // Jan
          { created_at: iso("2026-12-15 12:00"), source: "something_new" },
        ],
      }),
      "2026-12",
    );
    expect(r.leads).toBe(3);
    expect(r.leadsPrevMonth).toBe(1);
    expect(r.leadsBySource).toEqual([
      { label: "Website form", count: 1 },
      { label: "Text message", count: 1 },
      { label: "something_new", count: 1 },
    ]);
  });

  it("sorts sources by count", async () => {
    const leads = [..."aab"].map((s, i) => ({ created_at: iso(`2026-12-1${i} 10:00`), source: s === "a" ? "missed_call" : "booking" }));
    const r = await buildMonthlyReport(db({ leads }), "2026-12");
    expect(r.leadsBySource[0]).toEqual({ label: "Missed call", count: 2 });
  });

  it("adds up job amounts, and shows no money line when no job had an amount", async () => {
    const done = (local: string, amount_cents: number | null) => ({ stage: "completed", completed_at: iso(local), amount_cents });
    let r = await buildMonthlyReport(db({ leads: [done("2026-12-02 10:00", 25000), done("2026-12-03 10:00", null), done("2026-12-04 10:00", 1050)] }), "2026-12");
    expect(r.jobsDone).toBe(3);
    expect(r.revenueCents).toBe(26050);
    r = await buildMonthlyReport(db({ leads: [done("2026-12-02 10:00", null)] }), "2026-12");
    expect(r.revenueCents).toBeNull();
    r = await buildMonthlyReport(db({ leads: [done("2026-12-02 10:00", 0)] }), "2026-12");
    expect(r.revenueCents).toBe(0);
  });

  it("counts only sent outbound texts, by kind, and leaves out cancelled bookings", async () => {
    const r = await buildMonthlyReport(
      db({
        messages: [
          sms("2026-12-02 10:00", "lead_reply"),
          sms("2026-12-02 11:00", "lead_follow_up"),
          sms("2026-12-02 22:00", "after_hours"),
          sms("2026-12-03 10:00", "missed_call"),
          sms("2026-12-04 10:00", "review_request"),
          sms("2026-12-05 10:00", "booking_reminder"),
          sms("2026-12-05 10:05", "owner_alert"),
          sms("2026-12-06 10:00", "lead_reply", { status: "failed" }),
          sms("2026-12-06 10:00", "inbound", { direction: "inbound", status: "received" }),
          { ...sms("2026-12-07 10:00", "review_request"), channel: "email" },
        ],
        bookings: [
          { created_at: iso("2026-12-08 10:00"), status: "confirmed" },
          { created_at: iso("2026-12-09 10:00"), status: "cancelled" },
        ],
      }),
      "2026-12",
    );
    expect(r.autoReplies).toBe(3);
    expect(r.missedCallsCaught).toBe(1);
    expect(r.reviewRequests).toBe(2); // the text and the email
    expect(r.textsSent).toBe(7); // owner alerts count toward the plan's text cap too
    expect(r.bookings).toBe(1);
  });

  it("a website-only client (every module off) gets no automation lines", async () => {
    for (const mod of Object.values(cfg.modules) as { enabled: boolean }[]) mod.enabled = false;
    cfg.calLink = "";
    const r = await buildMonthlyReport(db({}), "2026-12");
    expect(r).toMatchObject({ bookings: null, reviewRequests: null, missedCallsCaught: null, autoReplies: null, textsSent: null, chatMessages: null });
  });

  it("still shows a line when a module was switched off mid-month but sent something", async () => {
    cfg.modules.missedCallTextBack.enabled = false;
    const r = await buildMonthlyReport(db({ messages: [sms("2026-12-03 10:00", "missed_call")] }), "2026-12");
    expect(r.missedCallsCaught).toBe(1);
  });

  it("shows bookings when Cal.com is linked even with reminders off", async () => {
    cfg.modules.bookingReminders.enabled = false;
    cfg.calLink = "example/visit";
    expect((await buildMonthlyReport(db({}), "2026-12")).bookings).toBe(0);
    cfg.calLink = "";
    expect((await buildMonthlyReport(db({}), "2026-12")).bookings).toBeNull();
  });

  it("includes chat messages only when the chat is on", async () => {
    expect((await buildMonthlyReport(db({}), "2026-12")).chatMessages).toBeNull();
    cfg.modules.aiChat.enabled = true;
    expect((await buildMonthlyReport(db({}), "2026-12")).chatMessages).toBe(42);
  });

  it("throws when the database errors, so the job retries instead of emailing zeros", async () => {
    await expect(buildMonthlyReport(db({}, { error: "timeout" }), "2026-12")).rejects.toThrow("timeout");
  });

  it("labels January correctly after a December", async () => {
    const r = await buildMonthlyReport(db({ leads: [{ created_at: iso("2026-12-10 10:00"), source: "sms" }] }), "2027-01");
    expect(r.label).toBe("January 2027");
    expect(r.leadsPrevMonth).toBe(1);
  });
});

describe("sinceLaunch (before-and-after)", () => {
  const now = { leads: 14, missedCallsCaught: 6, reviewRequests: 9, reminders: 11 };
  const setBefore = () => {
    cfg.results.launchedOn = "2027-01-15";
    Object.assign(cfg.results.before, { leadsPerMonth: 10, missedCallsPerWeek: 4, googleReviews: 20, googleRating: 4.5, noShowsPerMonth: 3 });
  };

  it("stays hidden until a launch date is set, and for a bad date", () => {
    setBefore();
    for (const bad of ["", "soon", "2027-1-5", "2027-13-05", "2027-02-30"]) {
      cfg.results.launchedOn = bad;
      expect(sinceLaunch("2027-03", now)).toBeNull();
    }
  });

  it("stays hidden for months before launch and when no question was answered", () => {
    setBefore();
    expect(sinceLaunch("2026-12", now)).toBeNull();
    cfg.results.before = { collectedOn: "", leadsPerMonth: null, missedCallsPerWeek: null, googleReviews: null, googleRating: null, noShowsPerMonth: null };
    expect(sinceLaunch("2027-03", now)).toBeNull();
  });

  it("numbers months from launch and flags a partial first month", () => {
    setBefore();
    expect(sinceLaunch("2027-01", now)).toMatchObject({ month: 1, partial: true, launchedOn: "Jan 15, 2027" });
    expect(sinceLaunch("2027-02", now)).toMatchObject({ month: 2, partial: false });
    expect(sinceLaunch("2028-01", now)?.month).toBe(13);
    cfg.results.launchedOn = "2027-01-01";
    expect(sinceLaunch("2027-01", now)?.partial).toBe(false);
  });

  it("words leads as more, fewer or about the same", () => {
    setBefore();
    const lead = (n: number) => sinceLaunch("2027-03", { ...now, leads: n })!.rows.find((r) => r.label === "Leads")!.note;
    expect(lead(14)).toBe("4 more than before");
    expect(lead(7)).toBe("3 fewer than before");
    expect(lead(10)).toBe("about the same");
  });

  it("uses the newest check-in for reviews and no-shows, even if listed out of order", () => {
    setBefore();
    cfg.results.checkIns = [
      { on: "2027-04-15", googleReviews: 31, googleRating: 4.7 },
      { on: "2027-02-15", googleReviews: 24, googleRating: 4.6, noShowsPerMonth: 2 },
    ];
    const rows = sinceLaunch("2027-04", now)!.rows;
    const reviews = rows.find((r) => r.label === "Google reviews")!;
    expect(reviews.before).toBe("20 reviews (4.5★)");
    expect(reviews.now).toBe("31 reviews (4.7★) on Apr 15");
    expect(reviews.note).toBe("11 new since launch · 9 review requests sent last month");
    expect(rows.find((r) => r.label === "No-shows")!.now).toBe("about 2 a month (as of Feb 15)");
  });

  it("before the first check-in says it's updated at the next one", () => {
    setBefore();
    const rows = sinceLaunch("2027-02", now)!.rows;
    expect(rows.find((r) => r.label === "Google reviews")!.now).toBe("updated at your next check-in");
  });

  it("doesn't claim new reviews when the count went down, and handles one review", () => {
    setBefore();
    cfg.results.before.googleRating = null;
    cfg.results.checkIns = [{ on: "2027-02-15", googleReviews: 18 }];
    const down = sinceLaunch("2027-02", { ...now, reviewRequests: null })!.rows.find((x) => x.label === "Google reviews")!;
    expect(down.before).toBe("20 reviews");
    expect(down.note).toBeUndefined();
    cfg.results.before.googleReviews = 1;
    expect(sinceLaunch("2027-02", now)!.rows.find((x) => x.label === "Google reviews")!.before).toBe("1 review");
  });

  it("leaves out the missed-call line when that module is off", () => {
    setBefore();
    const rows = sinceLaunch("2027-03", { ...now, missedCallsCaught: null })!.rows;
    expect(rows.map((r) => r.label)).not.toContain("Missed calls");
  });

  it("only shows lines for questions that were answered", () => {
    cfg.results.launchedOn = "2027-01-15";
    cfg.results.before.leadsPerMonth = 0;
    const rows = sinceLaunch("2027-03", now)!.rows;
    expect(rows.map((r) => r.label)).toEqual(["Leads"]);
    expect(rows[0]).toMatchObject({ before: "about 0 a month", note: "14 more than before" });
  });
});
