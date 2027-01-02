/** True when every listed environment variable is set and non-empty. */
export function hasEnv(...keys: string[]) {
  return keys.every((k) => Boolean(process.env[k]));
}

export const isProd = process.env.NODE_ENV === "production";

export const hasTwilio = () => hasEnv("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_PHONE_NUMBER");

/**
 * SMS_TEST_MODE=1: texts are logged (console + public.messages) instead of sent through Twilio,
 * so the text features can be tried with `npm run text` before Twilio is set up or approved.
 * Never on in Vercel Production, whatever the variable says.
 */
export const smsTestMode = () => process.env.SMS_TEST_MODE === "1" && process.env.VERCEL_ENV !== "production";
export const hasResend = () => hasEnv("RESEND_API_KEY", "CONTACT_FROM_EMAIL");
export const hasInngest = () => hasEnv("INNGEST_EVENT_KEY") || Boolean(process.env.INNGEST_DEV);
