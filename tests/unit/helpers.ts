import { afterEach } from "vitest";

import { site } from "@/site.config";

/** site.config.ts is `as const`; tests flip switches on a writable view and get it put back after each test. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const cfg = site as any;

const snapshot = structuredClone(site);

function restore(target: Record<string, unknown>, source: Record<string, unknown>) {
  for (const key of Object.keys(target)) if (!(key in source)) delete target[key];
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === "object" && !Array.isArray(value) && target[key] && typeof target[key] === "object") {
      restore(target[key] as Record<string, unknown>, value as Record<string, unknown>);
    } else {
      target[key] = structuredClone(value);
    }
  }
}

afterEach(() => restore(cfg, snapshot as unknown as Record<string, unknown>));

/** A moment given as wall-clock time with a UTC offset (Dallas: -6 in winter, -5 in summer). */
export function at(local: string, offsetHours = -6) {
  const [date, time] = local.split(" ");
  const sign = offsetHours < 0 ? "-" : "+";
  return new Date(`${date}T${time}:00${sign}${String(Math.abs(offsetHours)).padStart(2, "0")}:00`);
}
