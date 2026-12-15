"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { sendEvent } from "@/inngest/client";
import { requireStaff } from "@/lib/admin-auth";
import { LEAD_STAGES, type LeadStage } from "@/lib/leads";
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

export type MoveResult = { ok: true } | { ok: false; error: string };

/**
 * Moves a lead (a job) to another pipeline stage. Used by the drag-and-drop board and the
 * "Move to" menus. Moving into Done starts the review request, rebooking reminder and referral
 * ask (whichever are switched on); each waits its delay and checks the job is still Done
 * before sending, so moving it back out in time cancels them.
 */
export async function moveLead(id: string, stage: LeadStage): Promise<MoveResult> {
  const { supabase } = await requireStaff();
  const parsed = stageSchema.safeParse({ id, stage });
  if (!parsed.success) return { ok: false, error: "That move isn't allowed." };
  const done = parsed.data.stage === "completed";

  // Runs as the signed-in user, so the "Staff can update leads" RLS policy applies.
  // Moving into Done only matches a job that isn't Done yet, so the follow-ups start once.
  let update = supabase
    .from("leads")
    .update({ stage: parsed.data.stage, completed_at: done ? new Date().toISOString() : null })
    .eq("id", parsed.data.id);
  if (done) update = update.neq("stage", "completed");
  const { data, error } = await update.select("id");
  if (error) {
    console.error("[admin] stage update failed", error.message);
    return { ok: false, error: "Couldn't move that job. Try again." };
  }

  revalidatePath("/admin", "layout");
  if (done && data.length > 0) {
    try {
      await sendEvent({ name: "job/completed", data: { leadId: parsed.data.id } });
    } catch (e) {
      console.error("[admin] job/completed event failed", e);
      return { ok: false, error: "Moved to Done, but the follow-up texts couldn't be started." };
    }
  }
  return { ok: true };
}
