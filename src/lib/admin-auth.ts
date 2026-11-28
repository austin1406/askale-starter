import "server-only";
import { redirect } from "next/navigation";

import { getSupabaseServer } from "@/lib/supabase/server";

/**
 * Staff are Supabase users whose app_metadata.role is set by hand (never by the user):
 *   "admin"  = Askale (sees everything, including System status)
 *   "client" = the business owner or their staff (leads, bookings, messages)
 */
export type StaffRole = "admin" | "client";

export function staffRole(subject: { app_metadata?: object } | null | undefined): StaffRole | null {
  const role = (subject?.app_metadata as { role?: unknown } | undefined)?.role;
  return role === "admin" || role === "client" ? role : null;
}

/**
 * Call at the top of every admin page and admin server action.
 * The proxy already redirects signed-out visitors, but this check sits next to the data,
 * so an admin action can never run without a verified staff session.
 */
export async function requireStaff() {
  const supabase = await getSupabaseServer();
  if (!supabase) redirect("/admin/login");
  const { data } = await supabase.auth.getClaims();
  const role = staffRole(data?.claims);
  if (!role) redirect("/admin/login");
  return { supabase, role, email: (data!.claims.email as string | undefined) ?? "" };
}
