import { sendEvent } from "@/inngest/client";
import { readTwilioWebhook, say, twiml, xmlEscape } from "@/lib/messaging/twilio";
import { toE164 } from "@/lib/phone";
import { site } from "@/site.config";

/**
 * Twilio number → Voice → "A call comes in" → Webhook (POST) https://<domain>/api/twilio/voice
 *
 * Two ways to wire it (docs/automations.md):
 *  A. The Twilio number is the public number: we ring the real phone (TWILIO_FORWARD_TO) for
 *     20 seconds; if nobody answers, Twilio calls /api/twilio/voice/status → text-back.
 *  B. The business keeps its own number and its carrier forwards unanswered calls to the
 *     Twilio number (leave TWILIO_FORWARD_TO empty): every call here is already a missed call.
 */
export async function POST(request: Request) {
  const params = await readTwilioWebhook(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  const forwardTo = toE164(process.env.TWILIO_FORWARD_TO);
  if (!forwardTo) {
    if (params.From && params.CallSid) {
      await sendEvent({ name: "call/missed", data: { from: params.From, callSid: params.CallSid } });
    }
    return twiml(say(`Sorry we missed you. This is ${site.shortName}. We'll text you in a moment so you can reply there.`) + "<Hangup/>");
  }
  // callerId = the caller's number, so the owner sees who's ringing.
  const callerId = params.From ? ` callerId="${xmlEscape(params.From)}"` : "";
  return twiml(
    `<Dial timeout="20" answerOnBridge="true"${callerId} action="/api/twilio/voice/status" method="POST"><Number>${forwardTo}</Number></Dial>`,
  );
}
