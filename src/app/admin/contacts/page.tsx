import Link from "next/link";
import { Suspense } from "react";

import { AdminHeader } from "@/app/admin/admin-header";
import { AddCustomerForm } from "@/app/admin/contacts/forms";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { requireStaff } from "@/lib/admin-auth";
import { STAGE_LABELS, displayName, type Contact, type LeadStage } from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export default function ContactsPage({ searchParams }: PageProps<"/admin/contacts">) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <Contacts searchParams={searchParams} />
    </Suspense>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: site.timeZone });

type Row = Contact & { leads: { stage: LeadStage; created_at: string }[] };

/** Keeps only characters a name, phone or email can have, so the search can't break the query. */
function cleanQuery(raw: unknown) {
  const q = typeof raw === "string" ? raw : "";
  return q.replace(/[^\p{L}\p{N} @._+'-]/gu, "").trim().slice(0, 60);
}

async function Contacts({ searchParams }: { searchParams: PageProps<"/admin/contacts">["searchParams"] }) {
  const { supabase, email } = await requireStaff();
  const q = cleanQuery((await searchParams).q);

  let query = supabase
    .from("contacts")
    .select("id, created_at, updated_at, name, email, phone, leads(stage, created_at)")
    .order("updated_at", { ascending: false })
    .limit(200);
  if (q) {
    const text = q.replace(/[%_]/g, "");
    const digits = q.replace(/\D/g, "");
    const filters = [`name.ilike.*${text}*`, `email.ilike.*${text}*`];
    if (digits.length >= 3) filters.push(`phone.ilike.*${digits}*`);
    query = query.or(filters.join(","));
  }
  const { data, error } = await query;
  const rows = (data ?? []) as Row[];

  return (
    <>
      <AdminHeader title="Customers" email={email} current="contacts" />

      <form role="search" className="mt-8 flex max-w-md gap-2" action="/admin/contacts">
        <label htmlFor="q" className="sr-only">
          Search customers
        </label>
        <Input id="q" name="q" type="search" defaultValue={q} placeholder="Search name, phone or email" />
      </form>

      {error && (
        <p role="alert" className="mt-6 rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          Couldn&apos;t load customers: {error.message}
        </p>
      )}
      {!error && rows.length === 0 && (
        <p className="mt-8 text-muted-foreground">{q ? `No customers match “${q}”.` : "No customers yet. They appear here with their first lead."}</p>
      )}

      {rows.length > 0 && (
        <ul className="mt-6 divide-y divide-border rounded-2xl border border-border bg-card">
          {rows.map((c) => {
            const jobs = [...c.leads].sort((a, b) => b.created_at.localeCompare(a.created_at));
            const latest = jobs[0];
            return (
              <li key={c.id}>
                <Link
                  href={`/admin/contacts/${c.id}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 transition-colors hover:bg-muted/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{displayName(c)}</span>
                    <span className="block truncate text-sm text-muted-foreground">
                      {[c.phone && formatPhone(c.phone), c.email].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    {latest && <Badge>{STAGE_LABELS[latest.stage]}</Badge>}
                    <span className="font-mono text-xs text-muted-foreground">
                      {jobs.length} {jobs.length === 1 ? "job" : "jobs"} · {dateFmt.format(new Date(c.updated_at))}
                    </span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <section id="add" className="mt-12 scroll-mt-8">
        <h2 className="font-display text-2xl font-semibold">Add a customer</h2>
        <p className="mt-1 text-sm text-muted-foreground">For phone calls and walk-ins. Website, booking, text and missed-call leads are added automatically.</p>
        <div className="mt-4 max-w-3xl">
          <AddCustomerForm />
        </div>
      </section>
    </>
  );
}
