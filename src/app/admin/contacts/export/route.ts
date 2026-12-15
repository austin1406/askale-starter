import { connection } from "next/server";

import { requireStaff } from "@/lib/admin-auth";
import { toCsv, type ContactStats } from "@/lib/crm";
import { localDate } from "@/lib/hours";
import { site } from "@/site.config";

/**
 * Every customer as a CSV (opens in Excel / Google Sheets). Part of every plan: it's the client's
 * data. Staff only (the proxy and requireStaff), and the reads go through RLS like the pages.
 */
export async function GET() {
  await connection(); // always per request, never a cached file
  const { supabase } = await requireStaff();
  const [contactsRes, statsRes] = await Promise.all([
    supabase.from("contacts").select("id, created_at, name, phone, email, tags").order("created_at").limit(10000),
    supabase.from("contact_stats").select("contact_id, jobs, jobs_done, lifetime_cents, last_visit_at").limit(10000),
  ]);
  if (contactsRes.error) return new Response("Couldn't load customers.", { status: 500 });
  const stats = new Map(((statsRes.data ?? []) as ContactStats[]).map((s) => [s.contact_id, s]));

  const rows = (contactsRes.data ?? []).map((c) => {
    const s = stats.get(c.id as string);
    return [
      c.name,
      c.phone,
      c.email,
      (c.tags as string[]).join(", "),
      s?.jobs ?? 0,
      s?.jobs_done ?? 0,
      ((s?.lifetime_cents ?? 0) / 100).toFixed(2),
      s?.last_visit_at ? String(s.last_visit_at).slice(0, 10) : "",
      String(c.created_at).slice(0, 10),
    ];
  });
  const csv = toCsv(["name", "phone", "email", "tags", "jobs", "jobs_done", "lifetime_value", "last_visit", "customer_since"], rows);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${site.slug}-customers-${localDate()}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
