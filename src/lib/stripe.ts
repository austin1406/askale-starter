import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

import { hasEnv } from "@/lib/env";

/*
 * The client's own Stripe account (quotes → invoices, a paid CRM upgrade). Plain fetch calls to
 * the Stripe API, no SDK. Keys: STRIPE_SECRET_KEY (a restricted key with Customers and Invoices
 * write access is enough) and STRIPE_WEBHOOK_SECRET. See docs/setup-admin.md.
 */
export const hasStripe = () => hasEnv("STRIPE_SECRET_KEY");

type Params = Record<string, string | number | boolean | undefined | null>;

/** POST/GET to the Stripe API. The idempotency key makes a retried background step safe. */
export async function stripe<T = Record<string, unknown>>(
  method: "GET" | "POST",
  path: string,
  params: Params = {},
  idempotencyKey?: string,
): Promise<T> {
  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) body.append(k, String(v));
  const url = `https://api.stripe.com/v1/${path}${method === "GET" && body.size ? `?${body}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
      ...(method === "POST" ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "POST" ? body : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(`Stripe ${path} failed (${res.status}): ${data.error?.message ?? "unknown"}`);
  return data;
}

/**
 * Checks the Stripe-Signature header (t=…,v1=…) against STRIPE_WEBHOOK_SECRET and rejects
 * events older than 5 minutes, so a captured request can't be replayed.
 */
export function validStripeSignature(raw: string, header: string | null) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=", 2) as [string, string]));
  const t = Number(parts.t);
  if (!t || Math.abs(Date.now() / 1000 - t) > 300) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex"));
  return header
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .some((p) => {
      const given = Buffer.from(p.slice(3));
      return given.length === expected.length && timingSafeEqual(given, expected);
    });
}
