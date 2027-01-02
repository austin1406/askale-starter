import { sendEvent } from "@/inngest/client";
import { readTwilioWebhook, twiml } from "@/lib/messaging/twilio";
import { assistantHandles } from "@/lib/owner-assistant";
import { toE164 } from "@/lib/phone";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

const STOP = /^\s*(stop|stopall|unsubscribe|cancel|end|quit)\s*$/i;
const START = /^\s*(start|unstop|yes)\s*$/i;

/**
 * Twilio number → Messaging → "A message comes in" → Webhook (POST) https://<domain>/api/twilio/sms
 * Logs the text, honours STOP/START, links it to a lead, and lets the modules react
 * (forward to the owner, after-hours reply). Twilio itself also blocks texts to numbers that said STOP.
 */
export async function POST(request: Request) {
  const params = await readTwilioWebhook(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const from = toE164(params.From);
  const body = (params.Body ?? "").slice(0, 2000);
  if (!from) return twiml();

  const db = getSupabaseAdmin();
  if (!db) return twiml();

  if (STOP.test(body)) {
    await db.from("sms_opt_outs").upsert({ phone: from });
  } else if (START.test(body)) {
    await db.from("sms_opt_outs").delete().eq("phone", from);
  }

  // The owner texting from their own phone talks to the text assistant (site.modules.textAssistant),
  // not the customer flow: no lead, no forward, no after-hours reply.
  if (assistantHandles(from)) {
    await db.from("messages").insert({
      lead_id: null,
      channel: "sms",
      direction: "inbound",
      kind: "owner_command",
      to_address: params.To ?? "",
      from_address: from,
      body: body || "(empty)",
      status: "received",
      provider_id: params.MessageSid ?? null,
    });
    if (!STOP.test(body)) await sendEvent({ name: "owner/text", data: { from, body } });
    return twiml();
  }

  const { data: existing } = await db
    .from("leads")
    .select("id")
    .eq("phone", from)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  // New texters become leads too. The owner already gets the text forwarded, so no separate lead alert.
  let leadId: string | null = existing?.id ?? null;
  if (!leadId && !STOP.test(body)) {
    const { data } = await db.from("leads").insert({ phone: from, source: "sms", message: body || "(empty text)" }).select("id").single();
    leadId = data?.id ?? null;
  }

  await db.from("messages").insert({
    lead_id: leadId,
    channel: "sms",
    direction: "inbound",
    kind: "inbound",
    to_address: params.To ?? "",
    from_address: from,
    body: body || "(empty)",
    status: "received",
    provider_id: params.MessageSid ?? null,
  });

  if (!STOP.test(body) && !START.test(body)) {
    await sendEvent({ name: "sms/received", data: { from, body, leadId } });
  }
  return twiml(); // no automatic reply here; modules reply in the background
}
