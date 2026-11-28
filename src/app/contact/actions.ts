"use server";

import { headers } from "next/headers";
import { after } from "next/server";

import { contactConfirmationEmail, newLeadEmail } from "@/emails/templates";
import { sendEvent } from "@/inngest/client";
import { contactSchema, type ContactState } from "@/lib/contact-schema";
import { hasInngest, isProd } from "@/lib/env";
import { sendEmail } from "@/lib/messaging/email";
import { toE164 } from "@/lib/phone";
import { checkContactRateLimit } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { verifyTurnstile } from "@/lib/turnstile";
import { site } from "@/site.config";

/**
 * Contact form handler. Order matters: cheap checks first, then storage, then the slow work
 * (emails, texts) is handed to background jobs so the visitor gets an instant answer.
 */
export async function submitContact(_prev: ContactState, formData: FormData): Promise<ContactState> {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";

  // 1. Validate every field on the server.
  const raw = Object.fromEntries(formData);
  const values = {
    name: String(raw.name ?? ""),
    email: String(raw.email ?? ""),
    phone: String(raw.phone ?? ""),
    message: String(raw.message ?? ""),
  };
  const parsed = contactSchema.safeParse(raw);
  if (!parsed.success) {
    const fieldErrors: Partial<Record<keyof typeof values | "company_website", string>> = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0] as keyof typeof fieldErrors;
      fieldErrors[key] ??= issue.message;
    }
    // A filled honeypot means a bot: pretend it worked and drop it.
    if (fieldErrors.company_website) return { status: "success" };
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors, values };
  }
  const phone = parsed.data.phone ? toE164(parsed.data.phone) : null;
  if (parsed.data.phone && !phone) {
    return { status: "error", message: "Please fix the highlighted fields.", fieldErrors: { phone: "Please enter a 10-digit US number." }, values };
  }
  const lead = {
    name: parsed.data.name,
    email: parsed.data.email,
    phone,
    message: parsed.data.message,
    source: "website_form" as const,
    sms_consent: Boolean(phone && parsed.data.sms_consent),
  };

  // 2. Rate limit by IP.
  const rl = await checkContactRateLimit(ip);
  if (!rl.ok) {
    return { status: "error", message: "Too many messages from your connection. Please try again in a few minutes.", values };
  }

  // 3. Bot check.
  const ts = await verifyTurnstile(formData.get("cf-turnstile-response") as string | null, ip);
  if (!ts.ok) {
    return { status: "error", message: "We couldn't verify you're human. Please refresh and try again.", values };
  }

  // 4. Save the lead. RLS is on with no public policies; only this server key can write.
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    if (isProd) {
      // Deployed without database keys (e.g. a preview link). Say so instead of a fake "received".
      console.error("[contact] Supabase is not configured; message not saved.");
      return { status: "error", message: `This form can't send right now. Please call ${site.phone} or email ${site.email}.`, values };
    }
    return { status: "success" }; // local dev without Supabase
  }
  const { data, error } = await supabase.from("leads").insert(lead).select("id").single();
  if (error) {
    console.error("[contact] Supabase insert failed", error.message);
    return { status: "error", message: `Something went wrong on our side. Please call ${site.phone}.`, values };
  }

  // 5. Emails and automations run in the background (Inngest). Without Inngest, at least
  // the two emails go out right after the response.
  if (hasInngest()) {
    await sendEvent({ name: "lead/created", data: { leadId: data.id } });
  } else {
    after(async () => {
      const full = { ...lead, id: data.id };
      const to = process.env.CONTACT_TO_EMAIL;
      try {
        if (to) await sendEmail({ to, ...newLeadEmail(full), kind: "new_lead_alert", replyTo: lead.email, leadId: data.id });
        await sendEmail({ to: lead.email, ...contactConfirmationEmail(full), kind: "form_confirmation", leadId: data.id });
      } catch (e) {
        console.error("[contact] email failed", e);
      }
    });
  }

  return { status: "success" };
}
