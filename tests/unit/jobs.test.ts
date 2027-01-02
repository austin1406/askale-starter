import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* The background jobs for the new features, run with a fake Inngest `step` (step.run just runs). */

const mocks = vi.hoisted(() => ({
  sendSms: vi.fn<(o: { to: string; body: string; kind: string; leadId?: string | null }) => Promise<unknown>>(async () => ({ sent: true, id: "SM1" })),
  sentRecently: vi.fn<(...a: unknown[]) => Promise<boolean>>(async () => false),
  sendEmail: vi.fn<(o: Record<string, unknown>) => Promise<unknown>>(async () => ({ sent: true })),
  getLead: vi.fn(),
  aiTextReplyAvailable: vi.fn(() => true),
  afterHoursTextReply: vi.fn<(t: string, o: string | null) => Promise<string | null>>(async () => "We're closed, back tomorrow at 8 AM. - Example Plumbing"),
  buildMonthlyReport: vi.fn(),
  previousMonth: vi.fn(() => "2026-12"),
}));

vi.mock("@/inngest/client", () => ({
  inngest: { createFunction: (config: unknown, handler: unknown) => ({ config, handler }) },
}));
vi.mock("@/lib/messaging/sms", () => ({ sendSms: mocks.sendSms, sentRecently: mocks.sentRecently }));
vi.mock("@/lib/messaging/email", () => ({ sendEmail: mocks.sendEmail }));
vi.mock("@/lib/ai-chat", () => ({ aiTextReplyAvailable: mocks.aiTextReplyAvailable, afterHoursTextReply: mocks.afterHoursTextReply }));
vi.mock("@/lib/monthly-report", () => ({ buildMonthlyReport: mocks.buildMonthlyReport, previousMonth: mocks.previousMonth }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => ({}) }));
vi.mock("@/modules/shared", async () => ({
  ...(await vi.importActual<object>("@/modules/shared")),
  getLead: mocks.getLead,
  reportFailure: () => async () => {},
}));

import { afterHoursReply } from "@/modules/automations";
import { nudgeStaleLead, textOwnerNewLead } from "@/modules/core";
import { monthlyReport } from "@/modules/crm";

import { at, cfg } from "./helpers";

type Fn = { config: { id: string; triggers: unknown[] }; handler: (ctx: unknown) => Promise<unknown> };
const run = (fn: unknown, event: { data: unknown; ts?: number }) => {
  const step = {
    run: vi.fn(async (_name: string, cb: () => unknown) => cb()),
    sleepUntil: vi.fn<(name: string, when: string) => Promise<void>>(async () => {}),
  };
  return { result: (fn as Fn).handler({ event, step }), step };
};
const lead = (over = {}) => ({ id: "L1", name: "Maria Lopez", email: "m@example.com", phone: "+12145550199", message: "Leak", source: "website_form", stage: "new", contact_id: "C1", ...over });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getLead.mockReset(); // drop queued once-values a skipped job never used
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "t");
  vi.stubEnv("TWILIO_PHONE_NUMBER", "+12145550123");
  vi.stubEnv("OWNER_ALERT_PHONE", "+12145550111");
  vi.stubEnv("TWILIO_FORWARD_TO", "+12145550222");
  vi.stubEnv("CONTACT_TO_EMAIL", "owner@example.com");
  vi.stubEnv("REPORT_COPY_TO", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("after-hours text reply", () => {
  const text = (local: string, body = "Can you come tomorrow?") => ({ data: { from: "+12145550199", body, leadId: "L1" }, ts: at(local).getTime() });
  beforeEach(() => (cfg.modules.afterHoursReply.enabled = true));

  it("does nothing when the module is off", async () => {
    cfg.modules.afterHoursReply.enabled = false;
    expect(await run(afterHoursReply, text("2026-12-28 21:00")).result).toEqual({ skipped: "module off" });
  });

  it("does nothing during opening hours (judged by when the text arrived)", async () => {
    expect(await run(afterHoursReply, text("2026-12-28 10:00")).result).toEqual({ skipped: "open now" });
    expect(mocks.sendSms).not.toHaveBeenCalled();
  });

  it("answers with AI after hours and tells it when the business opens", async () => {
    await run(afterHoursReply, text("2026-12-28 21:00")).result;
    expect(mocks.afterHoursTextReply).toHaveBeenCalledWith("Can you come tomorrow?", "tomorrow at 8 AM");
    expect(mocks.sendSms).toHaveBeenCalledWith({ to: "+12145550199", body: "We're closed, back tomorrow at 8 AM. - Example Plumbing", kind: "after_hours", leadId: "L1" });
  });

  it("on Saturday evening says the business opens Monday", async () => {
    await run(afterHoursReply, text("2027-01-02 18:00")).result;
    expect(mocks.afterHoursTextReply).toHaveBeenCalledWith(expect.any(String), "Monday at 8 AM");
  });

  it("sends the fixed text when the Claude key is missing", async () => {
    mocks.aiTextReplyAvailable.mockReturnValueOnce(false);
    await run(afterHoursReply, text("2026-12-28 21:00")).result;
    expect(mocks.afterHoursTextReply).not.toHaveBeenCalled();
    expect(mocks.sendSms.mock.calls[0][0].body).toBe("Thanks for your text! Example Plumbing is closed right now. We'll reply first thing when we open.");
  });

  it("sends the fixed text when the AI call fails or refuses, so the customer always hears back", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.afterHoursTextReply.mockRejectedValueOnce(new Error("overloaded"));
    await run(afterHoursReply, text("2026-12-28 21:00")).result;
    mocks.afterHoursTextReply.mockResolvedValueOnce(null);
    await run(afterHoursReply, text("2026-12-28 21:05")).result;
    expect(mocks.sendSms.mock.calls.map((c) => c[0].body)).toEqual([expect.stringMatching(/^Thanks for your text!/), expect.stringMatching(/^Thanks for your text!/)]);
    warn.mockRestore();
  });

  it("replies once per 12 hours to the same number", async () => {
    mocks.sentRecently.mockResolvedValueOnce(true);
    expect(await run(afterHoursReply, text("2026-12-28 21:00")).result).toEqual({ skipped: "replied recently" });
    expect(mocks.sentRecently).toHaveBeenCalledWith("+12145550199", "after_hours", 12);
    expect(mocks.afterHoursTextReply).not.toHaveBeenCalled();
  });

  it("calls the AI and sends in separate steps, so a retried send doesn't ask Claude again", async () => {
    const { result, step } = run(afterHoursReply, text("2026-12-28 21:00"));
    await result;
    expect(step.run.mock.calls.map((c) => c[0])).toEqual(["check-recent", "write-reply", "reply"]);
  });
});

describe("owner text on every new lead", () => {
  it("texts OWNER_ALERT_PHONE with a link to the customer's page, not tied to the customer's thread", async () => {
    mocks.getLead.mockResolvedValueOnce(lead());
    await run(textOwnerNewLead, { data: { leadId: "L1" } }).result;
    const sent = mocks.sendSms.mock.calls[0][0];
    expect(sent).toMatchObject({ to: "+12145550111", kind: "owner_alert" });
    expect(sent.leadId).toBeUndefined();
    expect(sent.body).toContain(`${cfg.url}/admin/contacts/C1`);
  });

  it("falls back to TWILIO_FORWARD_TO, and links the dashboard when the lead has no customer yet", async () => {
    vi.stubEnv("OWNER_ALERT_PHONE", "");
    mocks.getLead.mockResolvedValueOnce(lead({ contact_id: null }));
    await run(textOwnerNewLead, { data: { leadId: "L1" } }).result;
    expect(mocks.sendSms.mock.calls[0][0]).toMatchObject({ to: "+12145550222" });
    expect(mocks.sendSms.mock.calls[0][0].body).toMatch(new RegExp(`${cfg.url}/admin$`));
  });

  it("is skipped when switched off, with no phone to text, or without Twilio (website-only plan)", async () => {
    cfg.ownerAlerts.newLeadText = false;
    expect(await run(textOwnerNewLead, { data: { leadId: "L1" } }).result).toEqual({ skipped: "owner text off" });
    cfg.ownerAlerts.newLeadText = true;
    vi.stubEnv("OWNER_ALERT_PHONE", "");
    vi.stubEnv("TWILIO_FORWARD_TO", "");
    expect(await run(textOwnerNewLead, { data: { leadId: "L1" } }).result).toEqual({ skipped: "owner text off" });
    vi.stubEnv("OWNER_ALERT_PHONE", "+12145550111");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "");
    expect(await run(textOwnerNewLead, { data: { leadId: "L1" } }).result).toEqual({ skipped: "owner text off" });
    expect(mocks.sendSms).not.toHaveBeenCalled();
  });

  it("is skipped when the lead was deleted before the job ran", async () => {
    mocks.getLead.mockResolvedValueOnce(null);
    expect(await run(textOwnerNewLead, { data: { leadId: "gone" } }).result).toEqual({ skipped: "lead not found" });
  });
});

describe("waiting-lead nudge", () => {
  const nudge = async (local: string, after: object = lead()) => {
    mocks.getLead.mockResolvedValueOnce(after);
    const { result, step } = run(nudgeStaleLead, { data: { leadId: "L1" }, ts: at(local).getTime() });
    const out = await result;
    return { out, due: step.sleepUntil.mock.calls[0]?.[1] };
  };

  it("waits 2 opening hours for a lead that comes in mid-morning", async () => {
    const { due } = await nudge("2026-12-28 10:00");
    expect(due).toBe(at("2026-12-28 12:00").toISOString());
  });

  it("a 10 PM lead nudges at 10 AM the next morning, not at midnight", async () => {
    expect((await nudge("2026-12-28 22:00")).due).toBe(at("2026-12-29 10:00").toISOString());
  });

  it("a lead late in the day that would nudge after closing nudges at the next opening", async () => {
    expect((await nudge("2026-12-28 17:00")).due).toBe(at("2026-12-29 08:00").toISOString());
  });

  it("Saturday afternoon lead skips closed Sunday", async () => {
    expect((await nudge("2027-01-02 13:00")).due).toBe(at("2027-01-04 08:00").toISOString());
  });

  it("emails the owner if the lead is still New, with when it came in", async () => {
    const { out } = await nudge("2026-12-28 10:00");
    expect(out).toEqual({ sent: true });
    const email = mocks.sendEmail.mock.calls[0][0];
    expect(email).toMatchObject({ to: "owner@example.com", kind: "stale_lead", subject: "Maria Lopez is still waiting for a reply" });
    expect(email.html).toContain("came in on Mon 10:00 AM");
  });

  it("stays quiet if the lead was moved on or deleted meanwhile", async () => {
    expect((await nudge("2026-12-28 10:00", lead({ stage: "contacted" }))).out).toEqual({ skipped: "already handled" });
    expect((await nudge("2026-12-28 10:00", null as unknown as object)).out).toEqual({ skipped: "already handled" });
    expect(mocks.sendEmail).not.toHaveBeenCalled();
  });

  it("is off at 0 hours or with no business email", async () => {
    cfg.ownerAlerts.staleLeadHours = 0;
    expect((await nudge("2026-12-28 10:00")).out).toEqual({ skipped: "nudge off" });
    cfg.ownerAlerts.staleLeadHours = 2;
    vi.stubEnv("CONTACT_TO_EMAIL", "");
    expect((await nudge("2026-12-28 10:00")).out).toEqual({ skipped: "nudge off" });
  });

  it("still nudges (straight after the wait) for a business with no opening hours set", async () => {
    for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) cfg.hours[d] = null;
    expect((await nudge("2026-12-28 22:00")).due).toBe(at("2026-12-29 00:00").toISOString());
  });
});

describe("monthly report email", () => {
  const fakeReport = { label: "December 2026", leads: 3, leadsPrevMonth: 1, leadsBySource: [], jobsDone: 0, revenueCents: null, bookings: null, reviewRequests: null, missedCallsCaught: null, autoReplies: null, textsSent: null, chatMessages: null, sinceLaunch: null };

  it("runs at 8 AM Dallas time on the 1st", () => {
    expect((monthlyReport as unknown as Fn).config.triggers).toEqual([{ cron: "TZ=America/Chicago 0 8 1 * *" }]);
  });

  it("emails last month's report to the business", async () => {
    mocks.buildMonthlyReport.mockResolvedValueOnce(fakeReport);
    await run(monthlyReport, { data: {} }).result;
    expect(mocks.buildMonthlyReport).toHaveBeenCalledWith(expect.anything(), "2026-12");
    expect(mocks.sendEmail.mock.calls[0][0]).toMatchObject({ to: "owner@example.com", kind: "monthly_report", subject: "Your December 2026 report: 3 new leads", bcc: undefined });
  });

  it("sends Askale a hidden copy when REPORT_COPY_TO is set", async () => {
    vi.stubEnv("REPORT_COPY_TO", "reports@askale.app");
    mocks.buildMonthlyReport.mockResolvedValueOnce(fakeReport);
    await run(monthlyReport, { data: {} }).result;
    expect(mocks.sendEmail.mock.calls[0][0].bcc).toBe("reports@askale.app");
  });

  it("is skipped when switched off or there's no business email", async () => {
    cfg.crm.monthlyReport.enabled = false;
    expect(await run(monthlyReport, { data: {} }).result).toEqual({ skipped: "report off" });
    cfg.crm.monthlyReport.enabled = true;
    vi.stubEnv("CONTACT_TO_EMAIL", "");
    expect(await run(monthlyReport, { data: {} }).result).toEqual({ skipped: "report off" });
    expect(mocks.buildMonthlyReport).not.toHaveBeenCalled();
  });
});

describe("review request link guard", () => {
  it("doesn't send the example Google link to a real customer", async () => {
    const { reviewRequest } = await import("@/modules/automations");
    mocks.getLead.mockResolvedValue(lead({ stage: "completed" }));
    const step = { run: async (_n: string, cb: () => unknown) => cb(), sleep: async () => {} };
    const out = await (reviewRequest as unknown as Fn).handler({ event: { data: { leadId: "L1" } }, step });
    expect(out).toEqual({ skipped: "link not set up" });
    expect(mocks.sendSms).not.toHaveBeenCalled();
  });
});
