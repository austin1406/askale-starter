"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { sendEvent } from "@/inngest/client";
import { requireStaff } from "@/lib/admin-auth";
import { LEAD_STAGES } from "@/lib/leads";
import { checkLoginRateLimit } from "@/lib/rate-limit";
import { getSupabaseServer } from "@/lib/supabase/server";
import { site } from "@/site.config";

export type LoginState = { error?: string; sent?: boolean; email?: string };

const loginSchema = z.object({ email: z.string().trim().toLowerCase().email("Enter a valid email.").max(254) });

/**
 * Emails a one-time sign-in link. shouldCreateUser: false means only accounts you created
 * in Supabase can get a link; sign-ups are also turned off in the Supabase dashboard.
 */
export async function requestMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "");
  const parsed = loginSchema.safeParse({ email });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check your email.", email };

  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  const rl = await checkLoginRateLimit(ip);
  if (!rl.ok) return { error: "Too many attempts. Try again in 10 minutes.", email };

  const supabase = await getSupabaseServer();
  if (!supabase) return { error: "Sign-in isn't set up on this deployment.", email };

  // The link comes back to this same site (live domain or a preview), which must be in
  // Supabase → Authentication → URL Configuration → Redirect URLs.
  const origin = h.get("origin") || site.url;
  const { error } = await supabase.auth.signInWithOtp({
    email: parsed.data.email,
    options: { shouldCreateUser: false, emailRedirectTo: `${origin}/auth/confirm` },
  });
  // Unknown emails get the same answer, so the form doesn't reveal who has access.
  if (error && error.status !== 400 && error.status !== 422) {
    console.error("[admin] magic link failed", error.status, error.message);
    if (error.status === 429) return { error: "Too many links sent. Wait a minute and try again.", email };
  }
  return { sent: true, email: parsed.data.email };
}

export async function signOut() {
  const supabase = await getSupabaseServer();
  await supabase?.auth.signOut();
  redirect("/admin/login");
}

const stageSchema = z.object({ id: z.string().uuid(), stage: z.enum(LEAD_STAGES) });

export async function updateLeadStage(formData: FormData) {
  const { supabase } = await requireStaff();
  const parsed = stageSchema.safeParse({ id: formData.get("id"), stage: formData.get("stage") });
  if (!parsed.success) return;
  const { id, stage } = parsed.data;

  // Runs as the signed-in user, so the "Staff can update leads" RLS policy applies.
  const { data: before } = await supabase.from("leads").select("stage").eq("id", id).maybeSingle();
  const { error } = await supabase
    .from("leads")
    .update({ stage, completed_at: stage === "completed" ? new Date().toISOString() : null })
    .eq("id", id);
  if (error) {
    console.error("[admin] stage update failed", error.message);
    return;
  }
  // Marking "Job done" starts review requests, rebooking reminders and referral asks.
  if (stage === "completed" && before?.stage !== "completed") {
    await sendEvent({ name: "job/completed", data: { leadId: id } });
  }
  revalidatePath("/admin");
}
