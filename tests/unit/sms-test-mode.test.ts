import { beforeEach, describe, expect, it, vi } from "vitest";

const inserts: Record<string, unknown>[] = [];
const db = {
  from: () => {
    const q = {
      select: () => q,
      eq: () => q,
      gte: () => q,
      not: () => q,
      maybeSingle: async () => ({ data: null }),
      insert: async (row: Record<string, unknown>) => (inserts.push(row), { error: null }),
      then: (resolve: (v: { count: number }) => unknown) => resolve({ count: 0 }),
    };
    return q;
  },
};
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => db }));

import { smsTestMode } from "@/lib/env";
import { sendSms } from "@/lib/messaging/sms";

const fetchSpy = vi.fn();

beforeEach(() => {
  inserts.length = 0;
  fetchSpy.mockReset();
  vi.stubGlobal("fetch", fetchSpy);
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubEnv("SMS_TEST_MODE", "1");
  vi.stubEnv("VERCEL_ENV", "");
  vi.stubEnv("TWILIO_ACCOUNT_SID", "");
  vi.stubEnv("TWILIO_AUTH_TOKEN", "");
  vi.stubEnv("TWILIO_PHONE_NUMBER", "");
});

describe("SMS test mode", () => {
  it("is on only when SMS_TEST_MODE is exactly 1", () => {
    expect(smsTestMode()).toBe(true);
    vi.stubEnv("SMS_TEST_MODE", "true");
    expect(smsTestMode()).toBe(false);
    vi.stubEnv("SMS_TEST_MODE", "");
    expect(smsTestMode()).toBe(false);
  });

  it("is never on in Vercel Production", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(smsTestMode()).toBe(false);
    vi.stubEnv("VERCEL_ENV", "preview");
    expect(smsTestMode()).toBe(true);
  });

  it("logs the text without Twilio keys and never calls Twilio", async () => {
    const result = await sendSms({ to: "(214) 555-0199", body: "Hi there", kind: "lead_reply", leadId: "L1" });
    expect(result).toMatchObject({ sent: true });
    expect(result.sent && result.id.startsWith("test-")).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(inserts).toHaveLength(1);
    expect(inserts[0]).toMatchObject({
      to_address: "+12145550199",
      from_address: "+15555550100",
      body: "Hi there",
      kind: "lead_reply",
      lead_id: "L1",
      direction: "outbound",
    });
  });

  it("uses the real business number as sender when it's set, and still skips Twilio", async () => {
    vi.stubEnv("TWILIO_ACCOUNT_SID", "AC1");
    vi.stubEnv("TWILIO_AUTH_TOKEN", "t");
    vi.stubEnv("TWILIO_PHONE_NUMBER", "+12145550123");
    await sendSms({ to: "+12145550199", body: "x", kind: "k" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(inserts[0].from_address).toBe("+12145550123");
  });

  it("still rejects bad numbers", async () => {
    expect(await sendSms({ to: "123", body: "x", kind: "k" })).toEqual({ sent: false, reason: "invalid_number" });
    expect(inserts).toHaveLength(0);
  });

  it("falls back to 'not configured' in production without Twilio keys", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await sendSms({ to: "+12145550199", body: "x", kind: "k" })).toEqual({ sent: false, reason: "not_configured" });
    expect(inserts).toHaveLength(0);
  });
});
