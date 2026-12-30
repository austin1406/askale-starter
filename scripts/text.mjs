#!/usr/bin/env node
/**
 * Pretend to text (or miss a call from) the business number, against the site running locally.
 * Use it with SMS_TEST_MODE=1 so replies are logged instead of sent. See docs/test-texts-locally.md.
 *
 *   npm run text -- "today"                          the owner texts (first owner phone in .env.local)
 *   npm run text -- --from +12145550199 "hi, price?"  a customer texts
 *   npm run text -- --missed-call --from +12145550199  a customer calls and nobody answers
 *
 * Options: --url http://localhost:3000 (site to hit), --wait 25 (seconds to watch for replies).
 * Webhooks are signed with TWILIO_AUTH_TOKEN exactly like Twilio signs them, so the site's normal
 * signature check runs; nothing is bypassed.
 */
import { createHmac, randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";

// ---- .env.local --------------------------------------------------------------------------------
const env = { ...process.env };
if (existsSync(".env.local")) {
  for (const line of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith("#")) continue;
    if (env[m[1]] === undefined) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

// ---- arguments ---------------------------------------------------------------------------------
const args = process.argv.slice(2);
const opt = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const value = args[i + 1];
  args.splice(i, 2);
  return value;
};
const missedCall = args.includes("--missed-call");
if (missedCall) args.splice(args.indexOf("--missed-call"), 1);
const siteUrl = (opt("--url") || "http://localhost:3000").replace(/\/$/, "");
const waitSeconds = Number(opt("--wait") || 25);
const ownerPhone = (env.ASSISTANT_OWNER_PHONES || env.OWNER_ALERT_PHONE || env.TWILIO_FORWARD_TO || "").split(",")[0].trim();
const from = toE164(opt("--from") || ownerPhone);
const body = args.join(" ").trim();

function fail(message) {
  console.error(`\n  ${message}\n`);
  process.exit(1);
}
function toE164(raw) {
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return raw.startsWith("+") ? `+${digits}` : "";
}

if (!from) fail("No phone to text from. Pass --from +1..., or set OWNER_ALERT_PHONE in .env.local.");
if (!missedCall && !body) fail('Say what to text, e.g. npm run text -- "today"');
if (!env.TWILIO_AUTH_TOKEN) fail("Set TWILIO_AUTH_TOKEN in .env.local (any made-up value works in test mode).");
if (env.SMS_TEST_MODE !== "1") {
  console.warn("  Heads up: SMS_TEST_MODE isn't 1 in .env.local, so replies go out as REAL texts through Twilio.\n");
}

// ---- send the fake webhook ---------------------------------------------------------------------
const twilioNumber = env.TWILIO_PHONE_NUMBER || "+15555550100";
const sid = (prefix) => prefix + randomBytes(16).toString("hex");
const path = missedCall ? "/api/twilio/voice/status" : "/api/twilio/sms";
const params = missedCall
  ? { CallSid: sid("CA"), From: from, To: twilioNumber, DialCallStatus: "no-answer", CallStatus: "completed" }
  : { MessageSid: sid("SM"), From: from, To: twilioNumber, Body: body, NumMedia: "0" };

// Same recipe as src/lib/messaging/twilio.ts: base URL + path + sorted params, HMAC-SHA1 with the auth token.
const signedBase = (env.TWILIO_WEBHOOK_BASE_URL || siteUrl).replace(/\/$/, "");
const payload = signedBase + path + Object.keys(params).sort().map((k) => k + params[k]).join("");
const signature = createHmac("sha1", env.TWILIO_AUTH_TOKEN).update(payload).digest("base64");

const startedAt = new Date(Date.now() - 2000).toISOString();
const who = from === ownerPhone ? "owner" : "customer";
console.log(missedCall ? `\n  Missed call from ${from} (${who})` : `\n  ${from} (${who}) texts: "${body}"`);

let res;
try {
  res = await fetch(siteUrl + path, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "X-Twilio-Signature": signature },
    body: new URLSearchParams(params),
  });
} catch {
  fail(`Couldn't reach ${siteUrl}. Is \`npm run dev\` running?`);
}
if (res.status === 403) {
  fail(
    `The site rejected the signature. Set TWILIO_WEBHOOK_BASE_URL=${siteUrl} in .env.local and restart npm run dev.`,
  );
}
if (!res.ok) fail(`The site answered ${res.status}.`);
const said = (await res.text()).match(/<Say[^>]*>(.*?)<\/Say>/)?.[1];
if (said) console.log(`  Voice message they hear: "${said}"`);

// ---- watch for replies -------------------------------------------------------------------------
const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const key = env.SUPABASE_SERVICE_ROLE_KEY;
if (!supabaseUrl || !key) {
  console.log("  Sent. Add the Supabase keys to .env.local to see replies here; until then, watch the npm run dev window.\n");
  process.exit(0);
}

console.log(`  Waiting up to ${waitSeconds}s for replies (they run as background jobs, so keep the Inngest dev server open)...\n`);
const seen = new Set();
const deadline = Date.now() + waitSeconds * 1000;
let lastReplyAt = 0;
while (Date.now() < deadline) {
  const q = new URLSearchParams({
    select: "id,to_address,kind,body,created_at",
    direction: "eq.outbound",
    channel: "eq.sms",
    created_at: `gt.${startedAt}`,
    order: "created_at.asc",
  });
  const r = await fetch(`${supabaseUrl}/rest/v1/messages?${q}`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
  const rows = r.ok ? await r.json() : [];
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    lastReplyAt = Date.now();
    const to = row.to_address === from ? "you" : row.to_address === ownerPhone ? "the owner" : row.to_address;
    console.log(`  → to ${to} (${row.kind}):`);
    console.log(row.body.replace(/^/gm, "     ") + "\n");
  }
  // Stop a few seconds after the last reply, so follow-ups (e.g. the owner alert) still show.
  if (lastReplyAt && Date.now() - lastReplyAt > 6000) break;
  await new Promise((resolve) => setTimeout(resolve, 1500));
}
if (!seen.size) {
  console.log("  No reply. Check the npm run dev and Inngest windows for errors, and that the module is switched on in site.config.ts.\n");
}
