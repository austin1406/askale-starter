import { site } from "@/site.config";

export const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Day = (typeof DAYS)[number];

const DAY_LABELS: Record<Day, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};
const SCHEMA_DAYS: Record<Day, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

/** Day and "HH:MM" for a moment, in the business's own time zone. */
function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: site.timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return { day: get("weekday").slice(0, 3).toLowerCase() as Day, time: `${get("hour")}:${get("minute")}` };
}

/**
 * True when the business is open at this moment (per site.hours). A closing time at or before the
 * opening time means it closes after midnight (["18:00", "02:00"]); "00:00"–"24:00" is all day.
 */
export function isOpenAt(date = new Date()) {
  const { day, time } = localParts(date);
  const h = site.hours[day];
  if (h !== null) {
    const overnight = h[1] <= h[0];
    if (time >= h[0] && (overnight || time < h[1])) return true;
  }
  // Still open from last night's overnight hours?
  const prev = site.hours[DAYS[(DAYS.indexOf(day) + 6) % 7]];
  return prev !== null && prev[1] <= prev[0] && time < prev[1];
}

function to12h(t: string) {
  const [h, m] = t.split(":").map(Number);
  const suffix = h >= 12 && h < 24 ? "PM" : "AM"; // "24:00" (closing at midnight) is 12 AM
  const hr = h % 12 || 12;
  return m ? `${hr}:${String(m).padStart(2, "0")} ${suffix}` : `${hr} ${suffix}`;
}

/** Rows for an opening-hours table: [["Monday", "8 AM – 6 PM"], ...]. */
export function hoursRows() {
  return DAYS.map((d) => {
    const h = site.hours[d];
    const allDay = h && h[0] === "00:00" && (h[1] === "24:00" || h[1] === "00:00");
    return [DAY_LABELS[d], allDay ? "Open 24 hours" : h ? `${to12h(h[0])} – ${to12h(h[1])}` : "Closed"] as const;
  });
}

/** schema.org openingHoursSpecification for the LocalBusiness JSON-LD. */
export function openingHoursSchema() {
  return DAYS.flatMap((d) => {
    const h = site.hours[d];
    // schema.org writes "open until midnight" as 23:59; a closing time before the opening time means after midnight.
    const closes = h?.[1] === "24:00" ? "23:59" : h?.[1];
    return h ? [{ "@type": "OpeningHoursSpecification", dayOfWeek: SCHEMA_DAYS[d], opens: h[0], closes }] : [];
  });
}

/** "Tue, Dec 2 at 3:30 PM" in the business's time zone, for reminder texts. */
export function formatWhen(iso: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: site.timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })
    .format(new Date(iso))
    .replace(/, (\d{1,2}:\d{2})/, " at $1");
}

/**
 * A wall-clock time in the business's time zone ("2026-12-08", "09:00") → the real moment (Date).
 * Used for task due times typed in /admin. Handles daylight saving.
 */
export function zonedTime(date: string, time: string, timeZone: string = site.timeZone) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (t: number) => {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(new Date(t));
    const g = (type: string) => Number(p.find((x) => x.type === type)?.value);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour"), g("minute")) - t;
  };
  const first = asUtc - offsetAt(asUtc);
  return new Date(asUtc - offsetAt(first));
}

/** Today's date ("2026-12-08") in the business's time zone, plus n days. */
export function localDate(addDays = 0, from = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone }).format(new Date(from.getTime() + addDays * 86400_000));
}

/** "YYYY-MM" in the business's time zone. */
export const localMonth = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone, year: "numeric", month: "2-digit" }).format(d);

/** The next moment the business opens after `from` (now, if it's open). Null if it never opens. */
export function nextOpening(from = new Date()) {
  if (isOpenAt(from)) return from;
  // Step forward 15 minutes at a time for up to a week: simple and correct across DST changes.
  const t = new Date(Math.ceil(from.getTime() / 900_000) * 900_000);
  for (let i = 0; i < 7 * 24 * 4; i++, t.setTime(t.getTime() + 900_000)) {
    if (isOpenAt(t)) return new Date(t);
  }
  return null;
}

/** "Monday at 8 AM" (or "today at 8 AM" / "tomorrow at 8 AM") for the next opening, for texts. */
export function nextOpeningLabel(from = new Date()) {
  const open = nextOpening(from);
  if (!open) return null;
  const day = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone }).format(d);
  const time = new Intl.DateTimeFormat("en-US", { timeZone: site.timeZone, hour: "numeric", minute: "2-digit" })
    .format(open)
    .replace(":00", "");
  const today = day(from);
  // The calendar day after today (not "now + 24 hours", which lands on the same date when the
  // clocks go back and skips a day when they go forward).
  const [y, mo, d] = today.split("-").map(Number);
  const tomorrow = new Date(Date.UTC(y, mo - 1, d + 1)).toISOString().slice(0, 10);
  const which =
    day(open) === today
      ? "today"
      : day(open) === tomorrow
        ? "tomorrow"
        : new Intl.DateTimeFormat("en-US", { timeZone: site.timeZone, weekday: "long" }).format(open);
  return `${which} at ${time}`;
}
