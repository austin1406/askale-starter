import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createFakeDb } from "./helpers/fake-db";

/*
 * End-to-end-ish tests of "run it by text": the Inngest handler, the pending-code flow, Cal.com and
 * the SMS webhook routing, with the database, Twilio, email, Claude and Cal.com replaced by fakes.
 */

const h = vi.hoisted(() => ({
  db: null as ReturnType<typeof createFakeDb> | null,
  enabled: true,
  sms: vi.fn(),
  email: vi.fn(),
  parse: vi.fn(),
  sendEvent: vi.fn(),
}));

vi.mock("@/site.config", async (importOriginal) => {
  const { site } = await importOriginal<typeof import("@/site.config")>();
  const textAssistant = { ...site.modules.textAssistant };
  Object.defineProperty(textAssistant, "enabled", { get: () => h.enabled, enumerable: true });
  return { site: { ...site, modules: { ...site.modules, textAssistant } } };
});
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => h.db?.client ?? null }));
vi.mock("@/lib/messaging/sms", () => ({ sendSms: h.sms }));
vi.mock("@/lib/messaging/email", () => ({ sendEmail: h.email }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn(), flush: vi.fn() }));
vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    messages = { parse: h.parse };
  },
}));
vi.mock("@/inngest/client", () => ({
  inngest: { createFunction: (opts: unknown, fn: unknown) => ({ opts, fn }) },
  sendEvent: h.sendEvent,
}));
vi.mock("@/lib/messaging/twilio", () => ({
  readTwilioWebhook: async (req: Request) => (req.headers.get("x-test-bad-signature") ? null : Object.fromEntries(new URLSearchParams(await req.text()))),
  twiml: () => new Response("<Response/>", { headers: { "Content-Type": "text/xml" } }),
}));

import { MAX_CODE_ATTEMPTS } from "@/lib/owner-assistant-server";
import { handleOwnerText, ownerAssistant } from "@/modules/owner-assistant";
import { POST as smsWebhook } from "@/app/api/twilio/sms/route";

const OWNER = "+12145550001";
const CUSTOMER = "+12145550101";
// Tue Jan 5 2027, 10:00 AM in Dallas.
const NOW = new Date("2027-01-05T16:00:00Z");

const step = { run: async <T>(_id: string, fn: () => Promise<T> | T) => fn() };
const text = (body: string, from = OWNER) => handleOwnerText({ data: { from, body }, ts: Date.now() }, step);

/** What the owner was texted, in order. */
const ownerTexts = () => h.sms.mock.calls.map(([o]) => o).filter((o) => o.to === OWNER).map((o) => o.body as string);
const lastOwnerText = () => ownerTexts().at(-1) ?? "";
const codeFrom = (t: string) => t.match(/Reply (\d{4}) to confirm/)?.[1] ?? "";
const actions = () => h.db!.tables.assistant_actions ?? [];

/** Makes the fake AI answer with this intent. */
function aiSays(intent: Record<string, unknown>) {
  h.parse.mockResolvedValueOnce({
    stop_reason: "end_turn",
    parsed_output: { action: "help", day: null, lead: null, booking: null, message: null, new_start: null, note: null, ...intent },
  });
}

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  h.enabled = true;
  h.db = createFakeDb({
    leads: [
      {
        id: "lead-1",
        created_at: "2027-01-05T14:00:00Z",
        name: "Maria Lopez",
        email: "maria@example.com",
        phone: CUSTOMER,
        message: "Kitchen sink is leaking",
        source: "website_form",
        stage: "new",
        sms_consent: true,
        contact_id: null,
      },
    ],
    bookings: [
      { id: "book-1", cal_uid: "cal-uid-1", title: "Drain cleaning", name: "Maria Lopez", email: "maria@example.com", phone: CUSTOMER, starts_at: "2027-01-05T20:00:00Z", status: "booked" },
    ],
  });
  h.sms.mockReset().mockResolvedValue({ sent: true, id: "SM123" });
  h.email.mockReset().mockResolvedValue({ sent: true, id: "em_1" });
  h.parse.mockReset();
  h.sendEvent.mockReset().mockResolvedValue(true);
  fetchMock.mockReset().mockResolvedValue(new Response(JSON.stringify({ status: "success", data: { uid: "cal-uid-2" } }), { status: 201 }));
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("OWNER_ALERT_PHONE", OWNER);
  vi.stubEnv("ASSISTANT_OWNER_PHONES", "");
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("CAL_API_KEY", "cal_test");
  vi.stubEnv("CAL_OWNER_EMAIL", "");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("the background job", () => {
  it("runs one owner text at a time so a request and its code can't race", () => {
    expect((ownerAssistant as unknown as { opts: { concurrency: unknown; triggers: unknown } }).opts).toMatchObject({
      concurrency: { limit: 1 },
      triggers: [{ event: "owner/text" }],
    });
  });

  it("ignores texts from anyone but the owner, even if one slips through", async () => {
    expect(await text("today", CUSTOMER)).toEqual({ skipped: "not the owner" });
    expect(h.sms).not.toHaveBeenCalled();
  });

  it("does nothing once the module is switched off", async () => {
    h.enabled = false;
    expect(await text("today")).toEqual({ skipped: "module off" });
    expect(h.sms).not.toHaveBeenCalled();
  });

  it("doesn't reply to 'ok' or 'thanks' (saves a text)", async () => {
    await text("thanks!");
    expect(h.sms).not.toHaveBeenCalled();
  });

  it("answers 'today' without calling the AI, and logs it as an assistant text", async () => {
    await text("today");
    expect(h.parse).not.toHaveBeenCalled();
    expect(h.sms).toHaveBeenCalledWith({ to: OWNER, body: "Today: 1 booking\n2:00 PM Maria Lopez - Drain cleaning", kind: "owner_assistant", ignoreCap: false });
  });

  it("still answers simple commands without the Claude key, and says what it can do otherwise", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await text("leads");
    expect(lastOwnerText()).toMatch(/^1 new lead:/);
    await text("tell Maria I'm on my way");
    expect(lastOwnerText()).toMatch(/^I only understand simple commands/);
    expect(h.parse).not.toHaveBeenCalled();
  });

  it("replies politely when the AI call fails, instead of retrying forever", async () => {
    h.parse.mockRejectedValueOnce(new Error("overloaded"));
    await expect(text("tell Maria I'm on my way")).resolves.toBeDefined();
    expect(lastOwnerText()).toMatch(/^Sorry, I couldn't work that out/);
  });

  it("treats a refusal or a cut-off AI answer as 'couldn't work it out'", async () => {
    h.parse.mockResolvedValueOnce({ stop_reason: "refusal", parsed_output: null });
    await text("something odd");
    expect(lastOwnerText()).toMatch(/^Sorry, I couldn't work that out/);
    h.parse.mockResolvedValueOnce({ stop_reason: "max_tokens", parsed_output: null });
    await text("something odd");
    expect(lastOwnerText()).toMatch(/^Sorry, I couldn't work that out/);
  });

  it("shows the AI only labelled lists, with the owner's text marked off", async () => {
    aiSays({ action: "help" });
    await text("hey there");
    const req = h.parse.mock.calls[0][0];
    expect(req.model).toBe("claude-haiku-5-5");
    expect(req.messages[0].content).toContain("B1: Maria Lopez");
    expect(req.messages[0].content).toContain("L1: Maria Lopez");
    expect(req.messages[0].content).toContain("<owner_text>hey there</owner_text>");
    expect(req.messages[0].content).not.toContain("lead-1");
  });
});

describe("replying to a lead by text", () => {
  it("waits for the code, then texts the customer once and marks the lead contacted", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi Maria, I can come at 3 today." });
    await text("tell maria I can come at 3");
    const ask = lastOwnerText();
    expect(ask).toMatch(/^Text Maria Lopez:\n"Hi Maria, I can come at 3 today."\nReply \d{4} to confirm, or NO to cancel\. \(15 min\)$/);
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(0); // nothing sent yet

    await text(codeFrom(ask));
    expect(h.sms).toHaveBeenCalledWith({ to: CUSTOMER, body: "Hi Maria, I can come at 3 today.", kind: "inbox", leadId: "lead-1" });
    expect(lastOwnerText()).toBe("Sent to Maria Lopez.");
    expect(h.db!.tables.leads[0].stage).toBe("contacted");
    expect(actions()[0]).toMatchObject({ status: "done", result: "Sent to Maria Lopez." });

    // A second copy of the code (double text, carrier retry) does nothing.
    await text(codeFrom(ask));
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(1);
    expect(lastOwnerText()).toMatch(/^There's nothing waiting for a code/);
  });

  it("asks for the code when the owner just says yes", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    await text("yes");
    expect(lastOwnerText()).toMatch(/reply with the 4-digit code/);
    expect(actions()[0].status).toBe("pending");
  });

  it("cancels on NO", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    await text("no");
    expect(lastOwnerText()).toBe("Okay, cancelled. Nothing was sent or changed.");
    expect(actions()[0].status).toBe("cancelled");
    await text("no");
    expect(lastOwnerText()).toMatch(/^Nothing was waiting/);
  });

  it("allows a typo in the code, but cancels after too many wrong tries", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    const code = codeFrom(lastOwnerText());
    const wrong = code === "1111" ? "2222" : "1111";
    await text(wrong);
    expect(lastOwnerText()).toMatch(/doesn't match.*2 tries left/);
    await text(wrong);
    expect(lastOwnerText()).toMatch(/1 try left/);
    await text(wrong);
    expect(lastOwnerText()).toMatch(/wrong too many times/);
    expect(actions()[0]).toMatchObject({ status: "cancelled", attempts: MAX_CODE_ATTEMPTS });
    await text(code); // the right code is no good now
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(0);
  });

  it("accepts the right code after one typo", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    const code = codeFrom(lastOwnerText());
    await text(code === "1111" ? "2222" : "1111");
    await text(code);
    expect(lastOwnerText()).toBe("Sent to Maria Lopez.");
  });

  it("drops a code that's too old", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    const code = codeFrom(lastOwnerText());
    vi.setSystemTime(new Date(NOW.getTime() + 16 * 60_000));
    await text(code);
    expect(lastOwnerText()).toMatch(/^That code expired/);
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(0);
  });

  it("keeps only the newest request: an older code stops working", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "First" });
    await text("tell maria first");
    const first = codeFrom(lastOwnerText());
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Second" });
    await text("actually tell maria second");
    const second = codeFrom(lastOwnerText());
    expect(actions().map((a) => a.status)).toEqual(["cancelled", "pending"]);
    if (first !== second) {
      await text(first);
      expect(lastOwnerText()).toMatch(/doesn't match/);
    }
    await text(second);
    expect(h.sms).toHaveBeenCalledWith(expect.objectContaining({ to: CUSTOMER, body: "Second" }));
    expect(h.sms).not.toHaveBeenCalledWith(expect.objectContaining({ to: CUSTOMER, body: "First" }));
  });

  it("tells the owner when the customer has opted out", async () => {
    h.sms.mockImplementation(async (o: { to: string }) => (o.to === CUSTOMER ? { sent: false, reason: "opted_out" } : { sent: true, id: "SM1" }));
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toBe("I couldn't send that (they replied STOP to texts). You can reply from /admin.");
    expect(actions()[0].status).toBe("failed");
    expect(h.db!.tables.leads[0].stage).toBe("new");
  });

  it("emails a lead who never agreed to texts", async () => {
    h.db!.tables.leads[0].sms_consent = false;
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi Maria" });
    await text("tell maria hi");
    expect(lastOwnerText()).toMatch(/^Email \(they haven't agreed to texts\) Maria Lopez/);
    await text(codeFrom(lastOwnerText()));
    expect(h.email).toHaveBeenCalledWith(expect.objectContaining({ to: "maria@example.com", kind: "inbox", leadId: "lead-1" }));
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(0);
  });

  it("fails safely if the lead was deleted in the meantime", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    h.db!.tables.leads = [];
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toMatch(/couldn't send that \(that lead no longer exists\)/);
  });

  it("refuses a lead the AI made up", async () => {
    aiSays({ action: "reply_to_lead", lead: "L7", message: "Hi" });
    await text("tell bob hi");
    expect(lastOwnerText()).toMatch(/couldn't find that customer/);
    expect(actions()).toHaveLength(0);
  });
});

describe("moving a booking by text", () => {
  it("moves it on Cal.com after the code, then texts the customer the new time", async () => {
    vi.stubEnv("CAL_OWNER_EMAIL", "owner@example.com");
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    expect(lastOwnerText()).toMatch(/^Move Maria Lopez from Tue, Jan 5 at 2:00 PM to Thu, Jan 7 at 3:00 PM\? I'll text them the new time\./);
    expect(fetchMock).not.toHaveBeenCalled();

    await text(codeFrom(lastOwnerText()));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.cal.com/v2/bookings/cal-uid-1/reschedule");
    expect(init.method).toBe("POST");
    expect(init.headers).toMatchObject({ Authorization: "Bearer cal_test", "cal-api-version": "2026-02-25" });
    expect(JSON.parse(init.body)).toEqual({ start: "2027-01-07T21:00:00.000Z", reschedulingReason: "Moved by the owner", rescheduledBy: "owner@example.com" });
    expect(h.sms).toHaveBeenCalledWith({
      to: CUSTOMER,
      body: "Hi Maria, Example Plumbing here. Your appointment has moved to Thu, Jan 7 at 3:00 PM. Reply here if that doesn't work for you.",
      kind: "owner_move_notice",
    });
    expect(lastOwnerText()).toBe("Done: Maria Lopez is now Thu, Jan 7 at 3:00 PM. I texted them the new time.");
  });

  it("leaves out rescheduledBy when no owner email is set", async () => {
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    await text(codeFrom(lastOwnerText()));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).not.toHaveProperty("rescheduledBy");
  });

  it("tells the owner if Cal.com says no, and doesn't text the customer", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ status: "error", error: { message: "User is not available at this time" } }), { status: 400 }));
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toBe("I couldn't move it (User is not available at this time). Nothing changed. You can move it in the Cal.com app.");
    expect(actions()[0].status).toBe("failed");
    expect(h.sms.mock.calls.filter(([o]) => o.to === CUSTOMER)).toHaveLength(0);
  });

  it("handles Cal.com being down or slow", async () => {
    fetchMock.mockRejectedValueOnce(new Error("The operation was aborted due to timeout"));
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toMatch(/^I couldn't move it \(The operation was aborted/);
  });

  it("won't move a booking that was cancelled or moved after the owner asked", async () => {
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    h.db!.tables.bookings[0].status = "cancelled";
    await text(codeFrom(lastOwnerText()));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lastOwnerText()).toMatch(/cancelled or already moved/);
  });

  it("won't move a booking whose time changed after the owner asked", async () => {
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    h.db!.tables.bookings[0].starts_at = "2027-01-05T21:00:00Z";
    await text(codeFrom(lastOwnerText()));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lastOwnerText()).toMatch(/time changed since you asked/);
  });

  it("still reports success if the courtesy text to the customer fails", async () => {
    h.sms.mockImplementation(async (o: { to: string }) => {
      if (o.to === CUSTOMER) throw new Error("Twilio down");
      return { sent: true, id: "SM1" };
    });
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toBe("Done: Maria Lopez is now Thu, Jan 7 at 3:00 PM. I couldn't text them, but Cal.com emails them the change.");
    expect(actions()[0].status).toBe("done");
  });

  it("says moving isn't set up without a Cal.com key", async () => {
    vi.stubEnv("CAL_API_KEY", "");
    aiSays({ action: "move_booking", booking: "B1", new_start: "2027-01-07T15:00" });
    await text("move maria to 3pm thursday");
    expect(lastOwnerText()).toMatch(/isn't set up yet/);
    expect(actions()).toHaveLength(0);
  });
});

describe("monthly limit", () => {
  const logCommands = (n: number) => {
    h.db!.tables.messages = Array.from({ length: n }, (_, i) => ({
      id: `m${i}`,
      created_at: "2027-01-03T12:00:00Z",
      kind: "owner_command",
      direction: "inbound",
      channel: "sms",
    }));
  };

  it("answers up to the cap", async () => {
    logCommands(300);
    await text("today");
    expect(lastOwnerText()).toMatch(/^Today:/);
  });

  it("says so once on the first text over the cap, then stays quiet", async () => {
    logCommands(301);
    await text("today");
    expect(lastOwnerText()).toMatch(/used this month's assistant texts/);
    logCommands(302);
    h.sms.mockClear();
    expect(await text("today")).toEqual({ skipped: "monthly command cap" });
    expect(h.sms).not.toHaveBeenCalled();
  });

  it("only counts this month (in Dallas time)", async () => {
    logCommands(400);
    h.db!.tables.messages.forEach((m) => (m.created_at = "2026-12-31T12:00:00Z"));
    await text("today");
    expect(lastOwnerText()).toMatch(/^Today:/);
  });

  it("still lets the owner confirm or cancel when over the cap", async () => {
    aiSays({ action: "reply_to_lead", lead: "L1", message: "Hi" });
    await text("tell maria hi");
    logCommands(500);
    await text(codeFrom(lastOwnerText()));
    expect(lastOwnerText()).toBe("Sent to Maria Lopez.");
  });
});

describe("the SMS webhook", () => {
  const post = (from: string, body: string, headers: Record<string, string> = {}) =>
    smsWebhook(
      new Request("https://example.com/api/twilio/sms", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", ...headers },
        body: new URLSearchParams({ From: from, To: "+12145550123", Body: body, MessageSid: "SMabc" }).toString(),
      }),
    );

  it("sends the owner's text to the assistant: no lead, no forward, no after-hours reply", async () => {
    await post(OWNER, "what's on today?");
    expect(h.sendEvent).toHaveBeenCalledWith({ name: "owner/text", data: { from: OWNER, body: "what's on today?" } });
    expect(h.sendEvent).not.toHaveBeenCalledWith(expect.objectContaining({ name: "sms/received" }));
    expect(h.db!.tables.leads).toHaveLength(1);
    expect(h.db!.tables.messages).toEqual([expect.objectContaining({ kind: "owner_command", direction: "inbound", lead_id: null, from_address: OWNER })]);
  });

  it("matches the owner even if Twilio sends the number without +1", async () => {
    await post("2145550001", "today");
    expect(h.sendEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "owner/text" }));
  });

  it("treats customers exactly as before", async () => {
    await post("+19725550199", "Do you fix water heaters?");
    expect(h.sendEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "sms/received" }));
    expect(h.sendEvent).not.toHaveBeenCalledWith(expect.objectContaining({ name: "owner/text" }));
    expect(h.db!.tables.leads).toHaveLength(2);
  });

  it("treats the owner like a customer when the module is off", async () => {
    h.enabled = false;
    await post(OWNER, "today");
    expect(h.sendEvent).toHaveBeenCalledWith(expect.objectContaining({ name: "sms/received" }));
  });

  it("still honours STOP from the owner and doesn't run it as a command", async () => {
    await post(OWNER, "STOP");
    expect(h.db!.tables.sms_opt_outs).toEqual([expect.objectContaining({ phone: OWNER })]);
    expect(h.sendEvent).not.toHaveBeenCalled();
  });

  it("passes the owner's 'yes' on (it's also a START keyword)", async () => {
    await post(OWNER, "yes");
    expect(h.sendEvent).toHaveBeenCalledWith({ name: "owner/text", data: { from: OWNER, body: "yes" } });
  });

  it("rejects requests that aren't signed by Twilio", async () => {
    const res = await post(OWNER, "today", { "x-test-bad-signature": "1" });
    expect(res.status).toBe(403);
    expect(h.sendEvent).not.toHaveBeenCalled();
  });

  it("ignores everyone when no owner number is configured", async () => {
    vi.stubEnv("OWNER_ALERT_PHONE", "");
    vi.stubEnv("TWILIO_FORWARD_TO", "");
    await post(OWNER, "today");
    expect(h.sendEvent).not.toHaveBeenCalledWith(expect.objectContaining({ name: "owner/text" }));
  });
});
