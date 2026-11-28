import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

import { site } from "@/site.config";

/**
 * Checks the X-Twilio-Signature header, so only Twilio can call our webhooks.
 * Twilio signs the full public URL plus every POST field sorted by name, with the auth token.
 * https://www.twilio.com/docs/usage/webhooks/webhooks-security
 */
export function verifyTwilioSignature(pathAndQuery: string, params: Record<string, string>, signature: string | null) {
  const token = process.env.TWILIO_AUTH_TOKEN;
  if (!token || !signature) return false;
  const base = (process.env.TWILIO_WEBHOOK_BASE_URL || site.url).replace(/\/$/, "");
  const payload = base + pathAndQuery + Object.keys(params).sort().map((k) => k + params[k]).join("");
  const expected = createHmac("sha1", token).update(payload).digest();
  const given = Buffer.from(signature, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** Reads a Twilio webhook (form-encoded POST) and verifies it. Returns null when the signature is wrong. */
export async function readTwilioWebhook(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return null;
  const params: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") params[k] = v;
  const url = new URL(request.url);
  const ok = verifyTwilioSignature(url.pathname + url.search, params, request.headers.get("x-twilio-signature"));
  return ok ? params : null;
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]!);

/** A TwiML response. Pass already-built XML for the body. */
export function twiml(inner = "") {
  return new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, {
    headers: { "Content-Type": "text/xml", "Cache-Control": "no-store" },
  });
}

export const say = (text: string) => `<Say voice="Polly.Joanna">${esc(text)}</Say>`;
export const xmlEscape = esc;
