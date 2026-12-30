import { describe, expect, it, vi } from "vitest";

// The module ships switched off; these tests are about how it behaves when a client has it on.
vi.mock("@/site.config", async (importOriginal) => {
  const { site } = await importOriginal<typeof import("@/site.config")>();
  return { site: { ...site, modules: { ...site.modules, textAssistant: { ...site.modules.textAssistant, enabled: true } } } };
});

import {
  assistantHandles,
  classifyOwnerText,
  confirmText,
  contextForPrompt,
  isOwnerNumber,
  newCode,
  ownerNumbers,
  planIntent,
  quickIntent,
  type AssistantContext,
  type Intent,
} from "@/lib/owner-assistant";

// Tue Jan 5 2027, 10:00 AM in Dallas (America/Chicago, UTC-6).
const NOW = new Date("2027-01-05T16:00:00Z");

const booking = (over: Partial<AssistantContext["bookings"][number]> = {}) => ({
  id: "b1",
  cal_uid: "cal-1",
  title: "Drain cleaning",
  name: "Maria Lopez",
  email: "maria@example.com",
  phone: "+12145550101",
  starts_at: "2027-01-05T20:00:00Z", // 2:00 PM today
  ...over,
});
const lead = (over: Partial<AssistantContext["leads"][number]> = {}) => ({
  id: "l1",
  created_at: "2027-01-05T14:00:00Z",
  name: "Maria Lopez",
  email: "maria@example.com",
  phone: "+12145550101",
  message: "Kitchen sink is leaking",
  source: "website_form",
  stage: "new",
  sms_consent: true,
  ...over,
});
const ctx = (over: Partial<AssistantContext> = {}): AssistantContext => ({
  nowIso: NOW.toISOString(),
  bookings: [booking()],
  leads: [lead()],
  canMoveBookings: true,
  ...over,
});
const intent = (over: Partial<Intent>): Intent => ({
  action: "help",
  day: null,
  lead: null,
  booking: null,
  message: null,
  new_start: null,
  note: null,
  ...over,
});

describe("who counts as the owner", () => {
  it("uses ASSISTANT_OWNER_PHONES first, as a comma list in any format", () => {
    const env = { ASSISTANT_OWNER_PHONES: "(214) 555-0001, +1 972 555 0002", OWNER_ALERT_PHONE: "+12145559999" };
    expect(ownerNumbers(env)).toEqual(["+12145550001", "+19725550002"]);
  });

  it("falls back to OWNER_ALERT_PHONE, then TWILIO_FORWARD_TO", () => {
    expect(ownerNumbers({ OWNER_ALERT_PHONE: "2145550003", TWILIO_FORWARD_TO: "2145550004" })).toEqual(["+12145550003"]);
    expect(ownerNumbers({ TWILIO_FORWARD_TO: "2145550004" })).toEqual(["+12145550004"]);
  });

  it("has no owner when nothing is set, so nobody can use the assistant", () => {
    expect(ownerNumbers({})).toEqual([]);
    expect(isOwnerNumber("+12145550001", {})).toBe(false);
  });

  it("ignores junk entries and duplicates", () => {
    expect(ownerNumbers({ ASSISTANT_OWNER_PHONES: "abc,, 2145550001,+12145550001" })).toEqual(["+12145550001"]);
  });

  it("matches the owner however Twilio formats the number, and nobody else", () => {
    const env = { OWNER_ALERT_PHONE: "+12145550001" };
    expect(isOwnerNumber("+12145550001", env)).toBe(true);
    expect(isOwnerNumber("2145550001", env)).toBe(true);
    expect(isOwnerNumber("+12145550002", env)).toBe(false);
    expect(isOwnerNumber("", env)).toBe(false);
    expect(isOwnerNumber(null, env)).toBe(false);
  });

  it("only handles texts when the module is on and the sender is the owner", () => {
    expect(assistantHandles("+12145550001", { OWNER_ALERT_PHONE: "+12145550001" })).toBe(true);
    expect(assistantHandles("+19725550123", { OWNER_ALERT_PHONE: "+12145550001" })).toBe(false);
  });
});

describe("reading the owner's text", () => {
  it.each(["4821", " 4821 "])("treats %j as a confirmation code", (t) => {
    expect(classifyOwnerText(t, NOW)).toEqual({ type: "confirm", code: "4821" });
  });

  it.each(["482", "48210", "4821!", "code 4821"])("doesn't treat %j as a code", (t) => {
    expect(classifyOwnerText(t, NOW).type).not.toBe("confirm");
  });

  it.each(["ok", "Okay", "thanks!", "Thank you.", "👍", "k", "", "   ", "Got it"])("doesn't answer acknowledgements like %j", (t) => {
    expect(classifyOwnerText(t, NOW).type).toBe("ack");
  });

  it.each(["no", "No.", "nope", "never mind", "nvm", "don't"])("treats %j as no", (t) => {
    expect(classifyOwnerText(t, NOW).type).toBe("decline");
  });

  it.each(["yes", "Y", "send it", "do it", "confirm"])("asks for the code when the owner says %j", (t) => {
    expect(classifyOwnerText(t, NOW).type).toBe("yes_without_code");
  });

  it.each(["help", "HELP", "?", "menu"])("shows help for %j", (t) => {
    expect(classifyOwnerText(t, NOW).type).toBe("help");
  });

  it("sends anything else to the AI", () => {
    expect(classifyOwnerText("tell Maria I'll be there at 3", NOW).type).toBe("command");
    expect(classifyOwnerText("no, move her to 4 instead", NOW).type).toBe("command");
  });

  it("answers today / tomorrow / leads without AI, using the business's date", () => {
    expect(quickIntent("Today?", NOW)).toMatchObject({ action: "show_bookings", day: "2027-01-05" });
    expect(quickIntent("tomorrow", NOW)).toMatchObject({ action: "show_bookings", day: "2027-01-06" });
    expect(quickIntent("what's on today", NOW)).toMatchObject({ action: "show_bookings" });
    expect(quickIntent("new leads", NOW)).toMatchObject({ action: "show_new_leads" });
    expect(quickIntent("leads from last week", NOW)).toBeNull();
  });

  it("uses Dallas time, not UTC, near midnight", () => {
    // 11:30 PM Jan 5 in Dallas is already Jan 6 in UTC.
    const lateNight = new Date("2027-01-06T05:30:00Z");
    expect(quickIntent("today", lateNight)).toMatchObject({ day: "2027-01-05" });
  });
});

describe("showing bookings", () => {
  it("lists the day's bookings with times in local time", () => {
    const c = ctx({ bookings: [booking(), booking({ id: "b2", name: "Sam Lee", title: null, starts_at: "2027-01-05T22:30:00Z" })] });
    const plan = planIntent(intent({ action: "show_bookings", day: "2027-01-05" }), c);
    expect(plan).toEqual({ reply: "Today: 2 bookings\n2:00 PM Maria Lopez - Drain cleaning\n4:30 PM Sam Lee" });
  });

  it("says so when the day is empty", () => {
    expect(planIntent(intent({ action: "show_bookings", day: "2027-01-06" }), ctx())).toEqual({ reply: "Tomorrow: no bookings." });
  });

  it("falls back to today when the AI gives a bad date", () => {
    expect(planIntent(intent({ action: "show_bookings", day: "next week" }), ctx())).toMatchObject({ reply: expect.stringMatching(/^Today: 1 booking\n/) });
  });

  it("won't guess about days it can't see", () => {
    expect(planIntent(intent({ action: "show_bookings", day: "2027-01-04" }), ctx())).toMatchObject({ reply: expect.stringContaining("only see bookings") });
    expect(planIntent(intent({ action: "show_bookings", day: "2027-03-01" }), ctx())).toMatchObject({ reply: expect.stringContaining("only see bookings") });
  });

  it("caps a busy day at 10 lines", () => {
    const many = Array.from({ length: 13 }, (_, i) => booking({ id: `b${i}`, name: `Customer ${i}`, starts_at: `2027-01-05T${String(17 + (i % 6)).padStart(2, "0")}:00:00Z` }));
    const plan = planIntent(intent({ action: "show_bookings", day: "2027-01-05" }), ctx({ bookings: many })) as { reply: string };
    expect(plan.reply).toContain("13 bookings");
    expect(plan.reply).toContain("+3 more in /admin");
  });

  it("shows a phone number when a booking has no name", () => {
    const plan = planIntent(intent({ action: "show_bookings", day: "2027-01-05" }), ctx({ bookings: [booking({ name: null })] })) as { reply: string };
    expect(plan.reply).toContain("(214) 555-0101");
  });
});

describe("showing new leads", () => {
  it("lists only leads still in New", () => {
    const c = ctx({ leads: [lead(), lead({ id: "l2", name: "Old Lead", stage: "contacted" })] });
    const plan = planIntent(intent({ action: "show_new_leads" }), c) as { reply: string };
    expect(plan.reply).toMatch(/^1 new lead:\nMaria Lopez \(214\) 555-0101, form, 2h ago/);
    expect(plan.reply).not.toContain("Old Lead");
  });

  it("is encouraging when there are none", () => {
    expect(planIntent(intent({ action: "show_new_leads" }), ctx({ leads: [] }))).toEqual({ reply: "No new leads waiting. Nice work!" });
  });
});

describe("replying to a lead", () => {
  it("asks for the code before texting, and shows the exact words", () => {
    const plan = planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "Hi Maria, I can come at 3 today." }), ctx());
    expect(plan).toEqual({
      ask: 'Text Maria Lopez:\n"Hi Maria, I can come at 3 today."',
      pending: { kind: "reply_to_lead", leadId: "l1", name: "Maria Lopez", body: "Hi Maria, I can come at 3 today.", channel: "sms" },
    });
  });

  it("accepts a lowercase label", () => {
    expect(planIntent(intent({ action: "reply_to_lead", lead: "l1", message: "Hi" }), ctx())).toHaveProperty("pending");
  });

  it.each([null, "L2", "L0", "B1", "maria", "L1; drop table"])("refuses a label that isn't in the list (%j)", (label) => {
    const plan = planIntent(intent({ action: "reply_to_lead", lead: label, message: "Hi" }), ctx());
    expect(plan).toMatchObject({ reply: expect.stringContaining("couldn't find") });
  });

  it("asks what to say when the message is empty", () => {
    expect(planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "  " }), ctx())).toEqual({ reply: "What should I say to Maria Lopez?" });
  });

  it("refuses an over-long message", () => {
    expect(planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "x".repeat(481) }), ctx())).toMatchObject({ reply: expect.stringContaining("too long") });
  });

  it("emails instead when the lead never agreed to texts", () => {
    const plan = planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "Hi" }), ctx({ leads: [lead({ sms_consent: false })] }));
    expect(plan).toMatchObject({ ask: expect.stringMatching(/^Email \(they haven't agreed to texts\)/), pending: { channel: "email" } });
  });

  it("can text people who texted or called in, even without the form box", () => {
    for (const source of ["sms", "missed_call"]) {
      const plan = planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "Hi" }), ctx({ leads: [lead({ sms_consent: false, source, email: null })] }));
      expect(plan).toMatchObject({ pending: { channel: "sms" } });
    }
  });

  it("says so when there's no way to reach them", () => {
    const plan = planIntent(intent({ action: "reply_to_lead", lead: "L1", message: "Hi" }), ctx({ leads: [lead({ sms_consent: false, email: null })] }));
    expect(plan).toMatchObject({ reply: expect.stringContaining("no phone or email") });
  });
});

describe("moving a booking", () => {
  const move = (new_start: string | null, c = ctx()) => planIntent(intent({ action: "move_booking", booking: "B1", new_start }), c);

  it("asks for the code, converting local time to the right moment", () => {
    const plan = move("2027-01-07T15:00");
    expect(plan).toEqual({
      ask: "Move Maria Lopez from Tue, Jan 5 at 2:00 PM to Thu, Jan 7 at 3:00 PM? I'll text them the new time.",
      pending: {
        kind: "move_booking",
        bookingId: "b1",
        calUid: "cal-1",
        name: "Maria Lopez",
        phone: "+12145550101",
        fromIso: "2027-01-05T20:00:00Z",
        toIso: "2027-01-07T21:00:00.000Z",
        textCustomer: true,
      },
    });
  });

  it("handles the daylight saving change", () => {
    const c = ctx({ nowIso: "2027-03-12T16:00:00Z", bookings: [booking({ starts_at: "2027-03-12T20:00:00Z" })] });
    // Mon Mar 15 2027 is after clocks go forward (UTC-5), so 10 AM is 15:00 UTC.
    expect(move("2027-03-15T10:00", c)).toMatchObject({ pending: { toIso: "2027-03-15T15:00:00.000Z" } });
  });

  it("doesn't offer to text a customer with no phone", () => {
    expect(move("2027-01-07T15:00", ctx({ bookings: [booking({ phone: null })] }))).toMatchObject({ pending: { textCustomer: false } });
  });

  it("warns when the new time is outside business hours", () => {
    expect(move("2027-01-07T20:00")).toMatchObject({ ask: expect.stringContaining("outside your usual hours") });
    expect(move("2027-01-10T10:00")).toMatchObject({ ask: expect.stringContaining("outside your usual hours") }); // Sunday, closed
  });

  it.each([null, "3pm", "2027-01-07", "2027-01-07 15:00", "2027-01-07T3:00"])("asks again for an unclear time (%j)", (t) => {
    expect(move(t)).toEqual({ reply: "What time should Maria Lopez move to?" });
  });

  it("refuses a time in the past or in the next 15 minutes", () => {
    expect(move("2027-01-04T15:00")).toMatchObject({ reply: expect.stringContaining("already passed") });
    expect(move("2027-01-05T10:05")).toMatchObject({ reply: expect.stringContaining("already passed") });
  });

  it("refuses a time more than 6 months out", () => {
    expect(move("2027-09-01T10:00")).toMatchObject({ reply: expect.stringContaining("6 months") });
  });

  it("notices when it's already at that time", () => {
    expect(move("2027-01-05T14:00")).toMatchObject({ reply: expect.stringContaining("already booked for") });
  });

  it("refuses a booking label that isn't in the list", () => {
    expect(planIntent(intent({ action: "move_booking", booking: "B9", new_start: "2027-01-07T15:00" }), ctx())).toMatchObject({
      reply: expect.stringContaining("couldn't find that booking"),
    });
  });

  it("says moving isn't set up when there's no Cal.com key", () => {
    expect(move("2027-01-07T15:00", ctx({ canMoveBookings: false }))).toMatchObject({ reply: expect.stringContaining("isn't set up") });
  });
});

describe("other answers", () => {
  it("passes on the AI's clarifying question, trimmed", () => {
    expect(planIntent(intent({ action: "clarify", note: "Which Maria?" }), ctx())).toEqual({ reply: "Which Maria?" });
    expect((planIntent(intent({ action: "clarify", note: "x".repeat(500) }), ctx()) as { reply: string }).reply).toHaveLength(300);
    expect(planIntent(intent({ action: "clarify", note: null }), ctx())).toMatchObject({ reply: expect.stringContaining("another way") });
  });

  it("explains what it can't do", () => {
    expect(planIntent(intent({ action: "unsupported", note: "Payments aren't connected." }), ctx())).toEqual({
      reply: "I can't do that by text yet (Payments aren't connected). Use /admin, or text HELP to see what I can do.",
    });
  });

  it("shows help", () => {
    expect((planIntent(intent({ action: "help" }), ctx()) as { reply: string }).reply).toContain("today (or tomorrow)");
  });
});

describe("what the AI is shown", () => {
  it("labels bookings and leads so the AI never has to copy an id", () => {
    const text = contextForPrompt(ctx());
    expect(text).toContain("B1: Maria Lopez, Tue, Jan 5 at 2:00 PM (2027-01-05), Drain cleaning");
    expect(text).toContain('L1: Maria Lopez, stage new, form, 2h ago, said: "Kitchen sink is leaking"');
    expect(text).toContain("today is 2027-01-05");
    expect(text).not.toContain("b1");
    expect(text).not.toContain("cal-1");
  });

  it("shows empty lists and whether moving is set up", () => {
    const text = contextForPrompt(ctx({ bookings: [], leads: [], canMoveBookings: false }));
    expect(text).toContain("Upcoming bookings (next 14 days):\n(none)");
    expect(text).toContain("Moving bookings: NOT set up");
  });
});

describe("codes", () => {
  it("are always 4 digits", () => {
    expect(newCode(() => 1000)).toBe("1000");
    expect(newCode(() => 9999)).toBe("9999");
    const random = vi.fn(() => 4821);
    newCode(random);
    expect(random).toHaveBeenCalledWith(1000, 10000); // 1000 up to (not including) 10000
  });

  it("go in the confirmation text with how long they last", () => {
    expect(confirmText("Move Maria?", "4821")).toBe("Move Maria?\nReply 4821 to confirm, or NO to cancel. (15 min)");
  });
});
