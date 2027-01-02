import { beforeEach, describe, expect, it, vi } from "vitest";

const lib = vi.hoisted(() => ({
  aiChatAvailable: vi.fn(() => true),
  checkChatRateLimit: vi.fn<(ip: string) => Promise<boolean>>(async () => true),
  takeMonthlyChatSlot: vi.fn(async () => true),
  chatReply: vi.fn<(m: unknown) => Promise<string>>(async () => "We serve Irving and Richardson."),
}));
const hdrs = vi.hoisted(() => ({ value: new Headers() }));
const sentry = vi.hoisted(() => ({ captureException: vi.fn() }));

vi.mock("@/lib/ai-chat", () => lib);
vi.mock("next/headers", () => ({ headers: async () => hdrs.value }));
vi.mock("@sentry/nextjs", () => sentry);

import { POST } from "@/app/api/chat/route";

const post = (body: unknown) =>
  POST(new Request("http://localhost/api/chat", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
const ok = { messages: [{ role: "user", content: "Do you serve Irving?" }] };

beforeEach(() => {
  vi.clearAllMocks();
  hdrs.value = new Headers();
});

describe("POST /api/chat", () => {
  it("answers a valid question and is never cached", async () => {
    const res = await post(ok);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reply: "We serve Irving and Richardson." });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("is 404 when the chat is off or missing its key", async () => {
    lib.aiChatAvailable.mockReturnValueOnce(false);
    const res = await post(ok);
    expect(res.status).toBe(404);
    expect(lib.chatReply).not.toHaveBeenCalled();
  });

  it("is 400 for broken JSON, an empty list, or a too-long message, and never calls Claude", async () => {
    for (const body of ["{not json", "", { messages: [] }, { messages: [{ role: "user", content: "x".repeat(601) }] }]) {
      const res = await post(body);
      expect(res.status).toBe(400);
    }
    expect(lib.chatReply).not.toHaveBeenCalled();
    expect(lib.takeMonthlyChatSlot).not.toHaveBeenCalled();
  });

  it("is 429 when the visitor is over the rate limit, before using a monthly slot", async () => {
    lib.checkChatRateLimit.mockResolvedValueOnce(false);
    const res = await post(ok);
    expect(res.status).toBe(429);
    expect(lib.takeMonthlyChatSlot).not.toHaveBeenCalled();
    expect(lib.chatReply).not.toHaveBeenCalled();
  });

  it("is 503 with a friendly message once the monthly cap is used up", async () => {
    lib.takeMonthlyChatSlot.mockResolvedValueOnce(false);
    const res = await post(ok);
    expect(res.status).toBe(503);
    expect((await res.json()).error).toMatch(/call or use the contact form/);
    expect(lib.chatReply).not.toHaveBeenCalled();
  });

  it("is 502 and reports to Sentry when Claude errors or times out", async () => {
    lib.chatReply.mockRejectedValueOnce(new Error("timeout"));
    const res = await post(ok);
    expect(res.status).toBe(502);
    expect(sentry.captureException).toHaveBeenCalledOnce();
  });

  it("rate-limits by the visitor's real IP (first x-forwarded-for entry)", async () => {
    hdrs.value = new Headers({ "x-forwarded-for": " 203.0.113.9 , 10.0.0.1" });
    await post(ok);
    expect(lib.checkChatRateLimit).toHaveBeenCalledWith("203.0.113.9");
  });

  it("falls back to x-real-ip, then to one shared bucket", async () => {
    hdrs.value = new Headers({ "x-real-ip": "198.51.100.4" });
    await post(ok);
    expect(lib.checkChatRateLimit).toHaveBeenLastCalledWith("198.51.100.4");
    hdrs.value = new Headers();
    await post(ok);
    expect(lib.checkChatRateLimit).toHaveBeenLastCalledWith("unknown");
  });

  it("sends Claude the cleaned-up conversation, not the raw body", async () => {
    await post({ messages: [{ role: "assistant", content: "old" }, { role: "user", content: "  hi  " }] });
    expect(lib.chatReply).toHaveBeenCalledWith([{ role: "user", content: "hi" }]);
  });
});
