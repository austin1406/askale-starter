import { describe, expect, it, vi } from "vitest";

import manifest from "@/app/manifest";
import { GET as review } from "@/app/review/route";
import { monthStart } from "@/lib/messaging/sms";
import { hasReviewLink } from "@/lib/template";

import { at, cfg } from "./helpers";

vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: () => null }));

describe("/review short link", () => {
  it("is 404 while the Google link is still the example or empty", () => {
    expect(review().status).toBe(404);
    cfg.googleReviewUrl = "";
    expect(review().status).toBe(404);
  });

  it("redirects to the client's Google review page", () => {
    cfg.googleReviewUrl = "https://g.page/r/CabcDEF123/review";
    const res = review();
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://g.page/r/CabcDEF123/review");
  });

  it("refuses a link that isn't https (a typo or a javascript: link)", () => {
    cfg.googleReviewUrl = "g.page/r/abc/review";
    expect(review().status).toBe(404);
    cfg.googleReviewUrl = "javascript:alert(1)";
    expect(hasReviewLink()).toBe(false);
  });
});

describe("home-screen dashboard (manifest)", () => {
  it("opens /admin full screen and is scoped to /admin, so visitors never get an install prompt", () => {
    const m = manifest();
    expect(m).toMatchObject({ start_url: "/admin", scope: "/admin", display: "standalone" });
    expect(m.icons?.map((i) => i.src)).toEqual(["/pwa-icon/192", "/pwa-icon/512", "/pwa-icon/512"]);
  });

  it("uses 'Dashboard' when the business name won't fit under a phone icon", () => {
    cfg.shortName = "Richardson Family Plumbing";
    expect(manifest().short_name).toBe("Dashboard");
    cfg.shortName = "Twelve Chars";
    expect(manifest().short_name).toBe("Twelve Chars");
  });
});

describe("monthly text cap window", () => {
  it("starts at midnight on the 1st in Dallas, matching the monthly report", () => {
    expect(monthStart(at("2026-12-15 12:00"))).toBe("2026-12-01T06:00:00.000Z");
    expect(monthStart(at("2026-07-15 12:00", -5))).toBe("2026-07-01T05:00:00.000Z");
  });

  it("doesn't roll over early on the evening of the last day (UTC is already next month)", () => {
    expect(monthStart(at("2026-12-31 20:00"))).toBe("2026-12-01T06:00:00.000Z");
    expect(monthStart(at("2027-01-01 00:00"))).toBe("2027-01-01T06:00:00.000Z");
  });
});
