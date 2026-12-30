import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeDb } from "./helpers/fake-db";

// How the text assistant's replies interact with the monthly text cap (site.smsMonthlyCap).
const h = vi.hoisted(() => ({ db: null as ReturnType<typeof createFakeDb> | null, counts: true }));

vi.mock("@/site.config", async (importOriginal) => {
  const { site } = await importOriginal<typeof import("@/site.config")>();
  const textAssistant = { ...site.modules.textAssistant };
  Object.defineProperty(textAssistant, "countsTowardTextCap", { get: () => h.counts, enumerable: true });
  return { site: { ...site, smsMonthlyCap: 3, modules: { ...site.modules, textAssistant } } };
});
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => h.db?.client ?? null }));

import { sendSms, smsSentThisMonth } from "@/lib/messaging/sms";

const sent = (kind: string) => ({ channel: "sms", direction: "outbound", status: "sent", kind, created_at: new Date().toISOString(), to_address: "+12145550999" });
const fetchMock = vi.fn();

beforeEach(() => {
  h.counts = true;
  h.db = createFakeDb({ messages: [sent("lead_reply"), sent("owner_assistant"), sent("owner_assistant")], sms_opt_outs: [] });
  fetchMock.mockReset().mockImplementation(async () => new Response(JSON.stringify({ sid: "SM1" }), { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "t");
  vi.stubEnv("TWILIO_PHONE_NUMBER", "+12145550123");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("assistant texts and the monthly cap", () => {
  it("count toward the cap by default", async () => {
    expect(await smsSentThisMonth()).toBe(3);
    expect(await sendSms({ to: "+12145550101", body: "Hi", kind: "lead_reply" })).toEqual({ sent: false, reason: "monthly_cap" });
  });

  it("don't count when countsTowardTextCap is off, so customer texts keep going", async () => {
    h.counts = false;
    expect(await smsSentThisMonth()).toBe(1);
    expect(await sendSms({ to: "+12145550101", body: "Hi", kind: "lead_reply" })).toEqual({ sent: true, id: "SM1" });
  });

  it("can still reach the owner past the cap when they don't count", async () => {
    h.db!.tables.messages.push(sent("lead_reply"), sent("lead_reply"), sent("lead_reply"));
    expect(await sendSms({ to: "+12145550001", body: "Today: no bookings.", kind: "owner_assistant", ignoreCap: true })).toEqual({ sent: true, id: "SM1" });
    expect(await sendSms({ to: "+12145550101", body: "Hi", kind: "lead_reply" })).toEqual({ sent: false, reason: "monthly_cap" });
  });

  it("never texts someone who replied STOP, cap or not", async () => {
    h.db!.tables.sms_opt_outs.push({ phone: "+12145550001" });
    expect(await sendSms({ to: "+12145550001", body: "x", kind: "owner_assistant", ignoreCap: true })).toEqual({ sent: false, reason: "opted_out" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
