import { describe, expect, it } from "vitest";

import { monthlyReportEmail, newLeadOwnerText, staleLeadEmail } from "@/emails/templates";
import type { MonthlyReport } from "@/lib/monthly-report";

const lead = (over: Partial<Parameters<typeof newLeadOwnerText>[0]> = {}) => ({
  id: "l1",
  name: "Maria Lopez",
  email: "maria@example.com",
  phone: "+12145550199",
  message: "Kitchen sink is leaking",
  source: "website_form",
  ...over,
});
const url = "https://example.com/admin/contacts/c1";

describe("newLeadOwnerText (text to the owner)", () => {
  it("has who, where from, the first words and the link", () => {
    expect(newLeadOwnerText(lead(), url)).toBe(`New lead (Website form): Maria Lopez, (214) 555-0199. "Kitchen sink is leaking" ${url}`);
  });

  it("stays plain ASCII (one emoji or curly quote would double the cost)", () => {
    const t = newLeadOwnerText(lead({ name: "José “Pepe” Núñez 👋", message: "Need help ASAP 🙏 it’s urgent" }), url);
    expect(t).toMatch(/^[\x20-\x7E]+$/);
    expect(t).toContain("Jose Pepe Nunez");
    expect(t).toContain('"Need help ASAP its urgent"');
  });

  it("shortens a long message to 60 characters", () => {
    const t = newLeadOwnerText(lead({ message: "a".repeat(200) }), url);
    expect(t).toContain(`"${"a".repeat(57)}..."`);
    expect(newLeadOwnerText(lead({ message: "b".repeat(60) }), url)).toContain(`"${"b".repeat(60)}"`);
  });

  it("collapses newlines in the message onto one line", () => {
    expect(newLeadOwnerText(lead({ message: "Line one\n\nLine two\r\n" }), url)).toContain('"Line one Line two"');
  });

  it("falls back to email when there's no phone, and to 'someone' when there's nothing", () => {
    expect(newLeadOwnerText(lead({ phone: null }), url)).toContain("Maria Lopez, maria@example.com.");
    expect(newLeadOwnerText(lead({ name: null, phone: null, email: null, message: null }), url)).toBe(`New lead (Website form): someone. ${url}`);
  });

  it("handles a name with no Latin letters (it's dropped, the phone is kept)", () => {
    expect(newLeadOwnerText(lead({ name: "王伟" }), url)).toContain("): (214) 555-0199.");
  });

  it("shows unknown sources as they are", () => {
    expect(newLeadOwnerText(lead({ source: "google_ads" }), url)).toContain("New lead (google_ads)");
  });
});

describe("staleLeadEmail (waiting-lead nudge)", () => {
  it("names the lead, when it came in, and how to stop the reminder", () => {
    const e = staleLeadEmail(lead(), "on Mon, 9:15 AM", url);
    expect(e.subject).toBe("Maria Lopez is still waiting for a reply");
    expect(e.html).toContain("came in on Mon, 9:15 AM");
    expect(e.html).toContain('href="tel:+12145550199"');
    expect(e.html).toContain(url);
    expect(e.html).toContain("move it to Contacted");
  });

  it("escapes anything a visitor typed", () => {
    const e = staleLeadEmail(lead({ name: '<img src=x onerror="alert(1)">', message: "<script>x</script>" }), "on Mon", url);
    expect(e.html).not.toContain("<script>");
    expect(e.html).not.toContain("<img");
    expect(e.html).toContain("&lt;script&gt;");
  });

  it("uses the phone, then email, then 'A new lead' when there's no name", () => {
    expect(staleLeadEmail(lead({ name: null }), "x", url).subject).toBe("(214) 555-0199 is still waiting for a reply");
    expect(staleLeadEmail(lead({ name: null, phone: null }), "x", url).subject).toBe("maria@example.com is still waiting for a reply");
    const none = staleLeadEmail(lead({ name: null, phone: null, email: null, message: null }), "x", url);
    expect(none.subject).toBe("A new lead is still waiting for a reply");
    expect(none.html).not.toContain("tel:");
  });
});

const report = (over: Partial<MonthlyReport> = {}): MonthlyReport => ({
  month: "2026-12",
  label: "December 2026",
  leads: 12,
  leadsPrevMonth: 9,
  leadsBySource: [{ label: "Website form", count: 8 }, { label: "Missed call", count: 4 }],
  jobsDone: 5,
  revenueCents: 123456,
  bookings: 3,
  reviewRequests: 5,
  missedCallsCaught: 4,
  autoReplies: 10,
  textsSent: 1234,
  chatMessages: 61,
  sinceLaunch: null,
  ...over,
});

describe("monthlyReportEmail", () => {
  it("has the headline numbers, trend, money, sources and the dashboard link", () => {
    const e = monthlyReportEmail(report(), 500, "https://example.com/admin");
    expect(e.subject).toBe("Your December 2026 report: 12 new leads");
    expect(e.html).toContain("up 3 from the month before");
    expect(e.html).toContain("$1,234.56 recorded");
    expect(e.html).toContain("1,234 / 500");
    expect(e.html).toContain("Website form 8 · Missed call 4");
    expect(e.html).toContain("website chat messages answered");
    expect(e.html).toContain('href="https://example.com/admin"');
  });

  it("says 1 new lead (singular), down, same, and no trend after an empty month", () => {
    expect(monthlyReportEmail(report({ leads: 1 }), 500, "x").subject).toBe("Your December 2026 report: 1 new lead");
    expect(monthlyReportEmail(report({ leads: 4 }), 500, "x").html).toContain("down 5 from the month before");
    expect(monthlyReportEmail(report({ leads: 9 }), 500, "x").html).toContain("same as the month before");
    expect(monthlyReportEmail(report({ leadsPrevMonth: 0 }), 500, "x").html).not.toContain("month before");
  });

  it("an empty website-only month shows just leads and jobs, with no gaps or stray lines", () => {
    const e = monthlyReportEmail(
      report({ leads: 0, leadsPrevMonth: 0, leadsBySource: [], jobsDone: 0, revenueCents: null, bookings: null, reviewRequests: null, missedCallsCaught: null, autoReplies: null, textsSent: null, chatMessages: null }),
      500,
      "x",
    );
    expect(e.subject).toBe("Your December 2026 report: 0 new leads");
    for (const absent of ["texts used", "review requests", "missed calls", "online bookings", "Where leads came from", "recorded", "Since we launched"]) {
      expect(e.html).not.toContain(absent);
    }
    expect(e.html.match(/<tr>/g)).toHaveLength(1);
  });

  it("pads an odd number of stat boxes with an empty cell", () => {
    const e = monthlyReportEmail(report({ bookings: null, reviewRequests: null, missedCallsCaught: null, autoReplies: null, textsSent: null, chatMessages: 3 }), 500, "x");
    expect(e.html.match(/<tr>/g)).toHaveLength(2);
    expect(e.html).toContain('<td style="width:50%"></td>');
  });

  it("shows zero counts for modules that are on (0 is not hidden)", () => {
    expect(monthlyReportEmail(report({ missedCallsCaught: 0 }), 500, "x").html).toContain("missed calls texted back");
  });

  it("adds the Since we launched table, escaped, with the partial-month note", () => {
    const e = monthlyReportEmail(
      report({
        sinceLaunch: { month: 1, partial: true, launchedOn: "Dec 15, 2026", rows: [{ label: "Leads", before: "about 5 a month", now: "12 last month", note: "7 more <than> before" }] },
      }),
      500,
      "x",
    );
    expect(e.html).toContain("Since we launched");
    expect(e.html).toContain("Month 1 since your new site went live on Dec 15, 2026 (a partial month)");
    expect(e.html).toContain("7 more &lt;than&gt; before");
  });
});
