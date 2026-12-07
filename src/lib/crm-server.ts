import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * May we text this customer from the inbox? Same rule as the automations: they ticked the SMS
 * box on a form, or they started a conversation by calling or texting the business number.
 * (STOP replies, the monthly cap and logging are handled by sendSms().)
 */
export async function canTextContact(db: SupabaseClient, contactId: string, phone: string | null) {
  if (!phone) return false;
  const [leads, inbound] = await Promise.all([
    db
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId)
      .or("sms_consent.eq.true,source.in.(missed_call,sms)"),
    db
      .from("messages")
      .select("id", { count: "exact", head: true })
      .eq("contact_id", contactId)
      .eq("channel", "sms")
      .eq("direction", "inbound"),
  ]);
  return (leads.count ?? 0) > 0 || (inbound.count ?? 0) > 0;
}

/** The job a new message or quote belongs to: the customer's most recent one. */
export async function latestLeadId(db: SupabaseClient, contactId: string) {
  const { data } = await db
    .from("leads")
    .select("id")
    .eq("contact_id", contactId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.id as string | undefined) ?? null;
}
