import { Suspense } from "react";

import { signOut } from "@/app/admin/actions";
import { Automations } from "@/app/admin/automations";
import { StageSelect } from "@/app/admin/stage-select";
import { SystemStatus } from "@/app/admin/system-status";
import { Button } from "@/components/ui/button";
import { requireStaff } from "@/lib/admin-auth";
import { LEAD_STAGES, SOURCE_LABELS, STAGE_LABELS, type Booking, type Lead, type MessageRow } from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export default function AdminPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <Dashboard />
    </Suspense>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: site.timeZone,
});

async function Dashboard() {
  const { supabase, email, role } = await requireStaff();
  // Every read runs as the signed-in user: the "Staff can read …" RLS policies decide what comes back.
  const [leadsRes, bookingsRes, messagesRes] = await Promise.all([
    supabase
      .from("leads")
      .select("id, created_at, name, email, phone, message, source, stage, sms_consent")
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("bookings")
      .select("id, title, name, email, phone, starts_at, status")
      .eq("status", "booked")
      .gte("starts_at", new Date().toISOString())
      .order("starts_at")
      .limit(20),
    supabase
      .from("messages")
      .select("id, created_at, channel, direction, kind, to_address, from_address, body, status")
      .order("created_at", { ascending: false })
      .limit(30),
  ]);
  const leads = (leadsRes.data ?? []) as Lead[];
  const bookings = (bookingsRes.data ?? []) as Booking[];
  const messages = (messagesRes.data ?? []) as MessageRow[];
  const counts = Object.fromEntries(LEAD_STAGES.map((s) => [s, leads.filter((l) => l.stage === s).length]));

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">{site.shortName} dashboard</h1>
          <p className="mt-1 text-sm text-muted-foreground">Signed in as {email}</p>
        </div>
        <form action={signOut}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>

      {role === "admin" && (
        <div className="mt-10">
          <SystemStatus />
        </div>
      )}

      <h2 className="font-display mt-12 text-2xl font-semibold">Leads</h2>
      <p className="mt-1 text-sm text-muted-foreground">Mark a lead &quot;Job done&quot; to send the review request and other follow-ups that are switched on.</p>
      <ul className="mt-4 flex flex-wrap gap-2 font-mono text-xs">
        {LEAD_STAGES.map((s) => (
          <li key={s} className="rounded-full border border-border bg-card px-3 py-1">
            {STAGE_LABELS[s]}: {counts[s]}
          </li>
        ))}
      </ul>

      {leadsRes.error && (
        <p role="alert" className="mt-6 rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          Couldn&apos;t load leads: {leadsRes.error.message}
        </p>
      )}
      {!leadsRes.error && leads.length === 0 && <p className="mt-8 text-muted-foreground">No leads yet.</p>}

      <ul className="mt-6 space-y-4">
        {leads.map((lead) => (
          <li key={lead.id} className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">
                  {lead.name ?? (lead.phone ? formatPhone(lead.phone) : lead.email)}
                  <span className="ml-2 font-mono text-xs text-muted-foreground">{SOURCE_LABELS[lead.source] ?? lead.source}</span>
                </p>
                <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {lead.email && (
                    <a className="text-accent underline underline-offset-4" href={`mailto:${lead.email}`}>
                      {lead.email}
                    </a>
                  )}
                  {lead.phone && (
                    <a className="text-accent underline underline-offset-4" href={`tel:${lead.phone}`}>
                      {formatPhone(lead.phone)}
                    </a>
                  )}
                  {lead.phone && !lead.sms_consent && lead.source === "website_form" && (
                    <span className="text-muted-foreground">no texts</span>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-3">
                <time className="font-mono text-xs text-muted-foreground" dateTime={lead.created_at}>
                  {dateFmt.format(new Date(lead.created_at))}
                </time>
                <StageSelect id={lead.id} stage={lead.stage} />
              </div>
            </div>
            {lead.message && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{lead.message}</p>}
          </li>
        ))}
      </ul>

      <div className="mt-12 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="font-display text-2xl font-semibold">Upcoming bookings</h2>
          {bookings.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">
              {site.calLink ? "No upcoming bookings." : "Online booking isn't set up for this site."}
            </p>
          ) : (
            <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
              {bookings.map((b) => (
                <li key={b.id} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
                  <span>
                    <span className="font-medium">{b.name ?? b.email}</span>
                    {b.title && <span className="text-muted-foreground"> · {b.title}</span>}
                  </span>
                  <time className="font-mono text-xs text-muted-foreground" dateTime={b.starts_at}>
                    {dateFmt.format(new Date(b.starts_at))}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2 className="font-display text-2xl font-semibold">Recent messages</h2>
          {messages.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No texts or emails sent yet.</p>
          ) : (
            <ul className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
              {messages.map((msg) => (
                <li key={msg.id} className="px-4 py-3 text-sm">
                  <div className="flex flex-wrap justify-between gap-2 font-mono text-xs text-muted-foreground">
                    <span>
                      {msg.direction === "inbound" ? `Text from ${formatPhone(msg.from_address ?? "")}` : `${msg.channel === "sms" ? "Text" : "Email"} to ${msg.channel === "sms" ? formatPhone(msg.to_address) : msg.to_address}`}
                      {" · "}
                      {msg.kind.replaceAll("_", " ")}
                    </span>
                    <time dateTime={msg.created_at}>{dateFmt.format(new Date(msg.created_at))}</time>
                  </div>
                  <p className="mt-1 line-clamp-2">{msg.body}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <div className="mt-12">
        <Automations showKeys={role === "admin"} />
      </div>
    </>
  );
}
