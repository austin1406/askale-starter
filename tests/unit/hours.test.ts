import { describe, expect, it } from "vitest";

import { formatWhen, hoursRows, isOpenAt, localDate, localMonth, nextOpening, nextOpeningLabel, openingHoursSchema, zonedTime } from "@/lib/hours";

import { at, cfg } from "./helpers";

// Example hours: Mon-Fri 8 AM-6 PM, Sat 9 AM-2 PM, Sun closed, America/Chicago.
// 2026-12-28 is a Monday; 2027-01-02 is a Saturday.

describe("isOpenAt", () => {
  it("is open inside weekday hours and closed outside", () => {
    expect(isOpenAt(at("2026-12-28 10:00"))).toBe(true);
    expect(isOpenAt(at("2026-12-28 07:59"))).toBe(false);
    expect(isOpenAt(at("2026-12-28 22:00"))).toBe(false);
  });

  it("opens exactly at the opening minute and closes exactly at the closing minute", () => {
    expect(isOpenAt(at("2026-12-28 08:00"))).toBe(true);
    expect(isOpenAt(at("2026-12-28 17:59"))).toBe(true);
    expect(isOpenAt(at("2026-12-28 18:00"))).toBe(false);
  });

  it("uses Saturday's shorter hours and treats Sunday as closed", () => {
    expect(isOpenAt(at("2027-01-02 13:30"))).toBe(true);
    expect(isOpenAt(at("2027-01-02 14:00"))).toBe(false);
    expect(isOpenAt(at("2027-01-03 12:00"))).toBe(false);
  });

  it("reads the time in the business's zone, not UTC (7 PM Monday in Dallas is 1 AM Tuesday UTC)", () => {
    const t = at("2026-12-28 19:00");
    expect(t.getUTCDay()).toBe(2);
    expect(isOpenAt(t)).toBe(false);
  });

  it("handles summer time (CDT, UTC-5)", () => {
    expect(isOpenAt(at("2026-07-06 08:30", -5))).toBe(true);
    expect(isOpenAt(at("2026-07-06 07:30", -5))).toBe(false);
  });

  it("supports a business open all day", () => {
    cfg.hours.mon = ["00:00", "24:00"];
    expect(isOpenAt(at("2026-12-28 00:00"))).toBe(true);
    expect(isOpenAt(at("2026-12-28 23:59"))).toBe(true);
  });

  it("supports hours that run past midnight", () => {
    cfg.hours.fri = ["18:00", "02:00"];
    cfg.hours.sat = null;
    expect(isOpenAt(at("2027-01-01 17:00"))).toBe(false);
    expect(isOpenAt(at("2027-01-01 23:30"))).toBe(true);
    expect(isOpenAt(at("2027-01-02 01:30"))).toBe(true); // Saturday early morning, still Friday night
    expect(isOpenAt(at("2027-01-02 02:00"))).toBe(false);
  });

  it("carries Sunday-night hours into Monday morning", () => {
    cfg.hours.sun = ["20:00", "03:00"];
    expect(isOpenAt(at("2026-12-28 02:00"))).toBe(true);
    expect(isOpenAt(at("2026-12-28 03:00"))).toBe(false);
  });

  it("is never open when every day is closed", () => {
    for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) cfg.hours[d] = null;
    expect(isOpenAt(at("2026-12-28 10:00"))).toBe(false);
  });
});

describe("nextOpening / nextOpeningLabel", () => {
  it("returns now when open", () => {
    const t = at("2026-12-28 10:07");
    expect(nextOpening(t)).toEqual(t);
    expect(nextOpeningLabel(t)).toBe("today at 10:07 AM");
  });

  it("before opening: today at 8 AM", () => {
    expect(nextOpening(at("2026-12-28 06:10"))).toEqual(at("2026-12-28 08:00"));
    expect(nextOpeningLabel(at("2026-12-28 06:10"))).toBe("today at 8 AM");
  });

  it("after closing on a weekday: tomorrow at 8 AM", () => {
    expect(nextOpeningLabel(at("2026-12-28 21:00"))).toBe("tomorrow at 8 AM");
  });

  it("just before midnight still says tomorrow, just after says today", () => {
    expect(nextOpeningLabel(at("2026-12-28 23:59"))).toBe("tomorrow at 8 AM");
    expect(nextOpeningLabel(at("2026-12-29 00:01"))).toBe("today at 8 AM");
  });

  it("Friday night skips to Saturday's later opening", () => {
    expect(nextOpeningLabel(at("2027-01-01 19:00"))).toBe("tomorrow at 9 AM");
  });

  it("Saturday afternoon skips closed Sunday: Monday at 8 AM", () => {
    expect(nextOpeningLabel(at("2027-01-02 15:00"))).toBe("Monday at 8 AM");
  });

  it("shows minutes when the business opens on the half hour", () => {
    cfg.hours.tue = ["07:30", "17:00"];
    expect(nextOpeningLabel(at("2026-12-28 20:00"))).toBe("tomorrow at 7:30 AM");
  });

  it("returns null when the business never opens", () => {
    for (const d of ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]) cfg.hours[d] = null;
    expect(nextOpening(at("2026-12-28 10:00"))).toBeNull();
    expect(nextOpeningLabel(at("2026-12-28 10:00"))).toBeNull();
  });

  it("says tomorrow on the night the clocks go back (25-hour day)", () => {
    // Sun Nov 1 2026, 12:30 AM CDT. Closed Sunday, opens Monday Nov 2 at 8 AM = tomorrow.
    expect(nextOpeningLabel(at("2026-11-01 00:30", -5))).toBe("tomorrow at 8 AM");
  });

  it("doesn't say tomorrow for the day after tomorrow when the clocks go forward (23-hour day)", () => {
    // Sat Mar 13 2027, 11:30 PM CST. Sunday closed, so next is Monday Mar 15.
    expect(nextOpeningLabel(at("2027-03-13 23:30"))).toBe("Monday at 8 AM");
  });

  it("finds the opening right after the clocks go forward", () => {
    cfg.hours.sun = ["08:00", "12:00"];
    expect(nextOpening(at("2027-03-14 01:00"))).toEqual(at("2027-03-14 08:00", -5));
  });
});

describe("zonedTime", () => {
  it("turns a Dallas wall-clock time into the right moment in winter and summer", () => {
    expect(zonedTime("2026-12-08", "09:00").toISOString()).toBe("2026-12-08T15:00:00.000Z");
    expect(zonedTime("2026-07-08", "09:00").toISOString()).toBe("2026-07-08T14:00:00.000Z");
  });
  it("handles the days the clocks change", () => {
    expect(zonedTime("2027-03-14", "09:00").toISOString()).toBe("2027-03-14T14:00:00.000Z");
    expect(zonedTime("2026-11-01", "09:00").toISOString()).toBe("2026-11-01T15:00:00.000Z");
  });
  it("handles midnight and other zones", () => {
    expect(zonedTime("2027-01-01", "00:00").toISOString()).toBe("2027-01-01T06:00:00.000Z");
    expect(zonedTime("2027-01-01", "00:00", "America/New_York").toISOString()).toBe("2027-01-01T05:00:00.000Z");
  });
});

describe("dates and labels", () => {
  it("localDate and localMonth use Dallas dates near midnight UTC", () => {
    const t = at("2026-12-31 20:00"); // 2 AM Jan 1 UTC
    expect(localDate(0, t)).toBe("2026-12-31");
    expect(localMonth(t)).toBe("2026-12");
    expect(localDate(1, t)).toBe("2027-01-01");
  });

  it("formatWhen reads well for reminder texts", () => {
    expect(formatWhen("2026-12-01T21:30:00Z")).toBe("Tue, Dec 1 at 3:30 PM");
  });

  it("hoursRows and the schema match the config", () => {
    expect(hoursRows()[0]).toEqual(["Monday", "8 AM – 6 PM"]);
    expect(hoursRows()[6]).toEqual(["Sunday", "Closed"]);
    cfg.hours.sun = ["00:00", "24:00"];
    cfg.hours.sat = ["09:30", "12:15"];
    expect(hoursRows()[5]).toEqual(["Saturday", "9:30 AM – 12:15 PM"]);
    expect(hoursRows()[6]).toEqual(["Sunday", "Open 24 hours"]);
    cfg.hours.fri = ["18:00", "24:00"];
    expect(hoursRows()[4]).toEqual(["Friday", "6 PM – 12 AM"]);
    expect(openingHoursSchema()).toHaveLength(7);
    expect(openingHoursSchema().find((x) => x.dayOfWeek === "Sunday")).toMatchObject({ opens: "00:00", closes: "23:59" });
  });
});
