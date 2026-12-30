import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const anthropic = vi.hoisted(() => ({ create: vi.fn() }));
const redis = vi.hoisted(() => ({ store: new Map<string, number>(), expire: vi.fn() }));

vi.mock("@anthropic-ai/sdk", () => ({
  default: class {
    beta = { messages: { create: anthropic.create } };
  },
}));
vi.mock("@upstash/redis", () => ({
  Redis: {
    fromEnv: () => ({
      incr: async (k: string) => {
        const n = (redis.store.get(k) ?? 0) + 1;
        redis.store.set(k, n);
        return n;
      },
      expire: redis.expire,
      get: async (k: string) => redis.store.get(k) ?? null,
    }),
  },
}));
vi.mock("@upstash/ratelimit", () => ({
  Ratelimit: class {
    static slidingWindow() {
      return {};
    }
    limit = async () => ({ success: true });
  },
}));

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Cfg = any;

const text = (t: string, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "text", text: t }] });

/** A fresh copy of the module (and of site.config, so `setup` can flip switches) with these env vars. */
async function load(env: Record<string, string | undefined> = {}, setup: (cfg: Cfg) => void = () => {}) {
  vi.resetModules();
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v as string);
  const { site } = await import("@/site.config");
  setup(site);
  return Object.assign(await import("@/lib/ai-chat"), { cfg: site as Cfg });
}
const chatOn = (c: Cfg) => (c.modules.aiChat.enabled = true);

beforeEach(() => {
  anthropic.create.mockReset();
  redis.store.clear();
});
afterEach(() => vi.unstubAllEnvs());

describe("aiChatAvailable", () => {
  it("is off unless the switch is on and the key is set", async () => {
    let m = await load({ ANTHROPIC_API_KEY: "k", NODE_ENV: "development" });
    expect(m.aiChatAvailable()).toBe(false); // switch is off in the example config
    m = await load({ ANTHROPIC_API_KEY: "", NODE_ENV: "development" }, chatOn);
    expect(m.aiChatAvailable()).toBe(false);
    m = await load({ ANTHROPIC_API_KEY: "k", NODE_ENV: "development", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }, chatOn);
    expect(m.aiChatAvailable()).toBe(true);
  });

  it("in production also needs Upstash, so the bill stays capped", async () => {
    let m = await load({ ANTHROPIC_API_KEY: "k", NODE_ENV: "production", UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }, chatOn);
    expect(m.aiChatAvailable()).toBe(false);
    m = await load({ ANTHROPIC_API_KEY: "k", NODE_ENV: "production", UPSTASH_REDIS_REST_URL: "https://r", UPSTASH_REDIS_REST_TOKEN: "t" }, chatOn);
    expect(m.aiChatAvailable()).toBe(true);
  });
});

describe("monthly chat cap", () => {
  it("allows up to the cap, then says no, and sets an expiry once", async () => {
    const m = await load({ UPSTASH_REDIS_REST_URL: "https://r", UPSTASH_REDIS_REST_TOKEN: "t" }, (c) => (c.modules.aiChat.monthlyMessageCap = 3));
    expect([await m.takeMonthlyChatSlot(), await m.takeMonthlyChatSlot(), await m.takeMonthlyChatSlot()]).toEqual([true, true, true]);
    expect(await m.takeMonthlyChatSlot()).toBe(false);
    expect(redis.expire).toHaveBeenCalledTimes(1);
  });

  it("counts per site and per Dallas month, which the monthly report reads back", async () => {
    const m = await load({ UPSTASH_REDIS_REST_URL: "https://r", UPSTASH_REDIS_REST_TOKEN: "t" }, chatOn);
    await m.takeMonthlyChatSlot();
    const [key] = [...redis.store.keys()];
    expect(key).toMatch(new RegExp(`^${m.cfg.slug}:aichat:\\d{4}-\\d{2}$`));
    expect(await m.chatMessagesInMonth(key.split(":").pop()!)).toBe(1);
    expect(await m.chatMessagesInMonth("1999-01")).toBe(0);
  });

  it("reports null chat messages when the chat is off or there's no Redis", async () => {
    let m = await load({ UPSTASH_REDIS_REST_URL: "https://r", UPSTASH_REDIS_REST_TOKEN: "t" });
    expect(await m.chatMessagesInMonth("2026-12")).toBeNull();
    m = await load({ UPSTASH_REDIS_REST_URL: "", UPSTASH_REDIS_REST_TOKEN: "" }, chatOn);
    expect(await m.chatMessagesInMonth("2026-12")).toBeNull();
    expect(await m.takeMonthlyChatSlot()).toBe(true); // no Redis in dev: no cap to apply
  });
});

describe("chatReply", () => {
  it("returns Claude's text, trimmed", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("  We open at 8 AM.  "));
    expect(await m.chatReply([{ role: "user", content: "hours?" }])).toBe("We open at 8 AM.");
  });

  it("sends the business facts, the configured model, and no refusal-fallback beta on Haiku", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("ok"));
    await m.chatReply([{ role: "user", content: "hi" }]);
    const [params, opts] = anthropic.create.mock.calls[0];
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.betas).toBeUndefined();
    expect(params.system).toContain(m.cfg.name);
    expect(params.system).toContain("Monday 8 AM – 6 PM");
    expect(params.system).toContain(m.cfg.faqs[0].q);
    expect(opts.timeout).toBe(25_000);
  });

  it("uses the server-side fallback beta on non-Haiku models", async () => {
    const m = await load({}, (c) => (c.modules.aiChat.model = "claude-sonnet-5-6"));
    anthropic.create.mockResolvedValueOnce(text("ok"));
    await m.chatReply([{ role: "user", content: "hi" }]);
    expect(anthropic.create.mock.calls[0][0]).toMatchObject({ model: "claude-sonnet-5-6", fallbacks: "default" });
  });

  it("sends the fixed fallback (phone + contact form) on a refusal or an empty answer", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("", "refusal"));
    expect(await m.chatReply([{ role: "user", content: "x" }])).toMatch(/call \(214\) 555-0123.*\/contact/);
    anthropic.create.mockResolvedValueOnce({ stop_reason: "end_turn", content: [] });
    expect(await m.chatReply([{ role: "user", content: "x" }])).toMatch(/^Sorry/);
    anthropic.create.mockResolvedValueOnce({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "..." }] });
    expect(await m.chatReply([{ role: "user", content: "x" }])).toMatch(/^Sorry/);
  });

  it("throws API errors to the route (which answers 502)", async () => {
    const m = await load();
    anthropic.create.mockRejectedValueOnce(new Error("overloaded"));
    await expect(m.chatReply([{ role: "user", content: "x" }])).rejects.toThrow("overloaded");
  });
});

describe("afterHoursTextReply", () => {
  it("tells Claude when the business opens next and keeps the reply SMS-sized", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("z".repeat(500)));
    const reply = await m.afterHoursTextReply("Can you fix a leak tomorrow?", "tomorrow at 8 AM");
    expect(reply).toHaveLength(320);
    expect(anthropic.create.mock.calls[0][0].system).toContain("It opens again tomorrow at 8 AM.");
  });

  it("copes with an empty text (a picture message) and with no opening time", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("Thanks! We're closed right now."));
    await m.afterHoursTextReply("", null);
    const params = anthropic.create.mock.calls[0][0];
    expect(params.messages).toEqual([{ role: "user", content: "(empty text)" }]);
    expect(params.system).toContain("It is closed right now.");
  });

  it("cuts a very long incoming text to 1,000 characters before sending it to Claude", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("ok"));
    await m.afterHoursTextReply("w".repeat(5000), "today at 8 AM");
    expect(anthropic.create.mock.calls[0][0].messages[0].content).toHaveLength(1000);
  });

  it("returns null on a refusal so the job sends the fixed text", async () => {
    const m = await load();
    anthropic.create.mockResolvedValueOnce(text("", "refusal"));
    expect(await m.afterHoursTextReply("hi", "today at 8 AM")).toBeNull();
  });

  it("aiTextReplyAvailable needs both the switch and the key", async () => {
    let m = await load({ ANTHROPIC_API_KEY: "k" });
    expect(m.aiTextReplyAvailable()).toBe(true);
    m = await load({ ANTHROPIC_API_KEY: "" });
    expect(m.aiTextReplyAvailable()).toBe(false);
    m = await load({ ANTHROPIC_API_KEY: "k" }, (c) => (c.modules.afterHoursReply.ai = false));
    expect(m.aiTextReplyAvailable()).toBe(false);
  });
});
