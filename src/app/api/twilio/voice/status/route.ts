import { sendEvent } from "@/inngest/client";
import { readTwilioWebhook, say, twiml } from "@/lib/messaging/twilio";
import { site } from "@/site.config";

/** Called by Twilio when the forwarded call ends. Anything but "completed" is a missed call. */
export async function POST(request: Request) {
  const params = await readTwilioWebhook(request);
  if (!params) return new Response("Forbidden", { status: 403 });

  if (params.DialCallStatus === "completed") return twiml("<Hangup/>");

  if (params.From && params.CallSid) {
    await sendEvent({ name: "call/missed", data: { from: params.From, callSid: params.CallSid } });
  }
  const textBack = site.modules.missedCallTextBack.enabled;
  return twiml(
    say(
      textBack
        ? `Sorry we missed you. This is ${site.shortName}. We'll text you in a moment so you can reply there.`
        : `Sorry we missed you. This is ${site.shortName}. Please call back or text this number and we'll get back to you.`,
    ) + "<Hangup/>",
  );
}
