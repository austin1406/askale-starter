import { Suspense } from "react";

import Link from "next/link";

import { AdminHeader } from "@/app/admin/admin-header";
import { Automations } from "@/app/admin/automations";
import { PipelineBoard, type BoardLead } from "@/app/admin/pipeline-board";
import { SystemStatus } from "@/app/admin/system-status";
import { requireStaff } from "@/lib/admin-auth";
import { type Booking, type Lead, type MessageRow } from "@/lib/leads";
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

/** Done and Lost only show their most recent cards; the rest are on each customer's page. */
const CLOSED_LIMIT = 25;
const LEAD_COLUMNS = "id, created_at, name, email, phone, message, source, stage, sms_consent, contact_id, completed_at";

async function Dashboard() {
  const { supabase, email, role } = await requireStaff();
  // Every read runs as the signed-in user: the "Staff can read …" RLS policies decide what comes back.
  const [openRes, doneRes, lostRes, bookingsRes, messagesRes] = await Promise.all([
    supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .not("stage", "in", "(completed,lost)")
      .order("created_at", { ascending: false })
      .limit(300),
    supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("stage", "completed")
      .order("completed_at", { ascending: false, nullsFirst: false })
      .limit(CLOSED_LIMIT),
    supabase
      .from("leads")
      .select(LEAD_COLUMNS)
      .eq("stage", "lost")
      .order("created_at", { ascending: false })
      .limit(CLOSED_LIMIT),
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
  const leadsError = openRes.error ?? doneRes.error ?? lostRes.error;
  const leads = [...(openRes.data ?? []), ...(doneRes.data ?? []), ...(lostRes.data ?? [])] as Lead[];
  const board: BoardLead[] = leads.map((l) => ({ ...l, when: dateFmt.format(new Date(l.created_at)) }));
  const bookings = (bookingsRes.data ?? []) as Booking[];
  const messages = (messagesRes.data ?? []) as MessageRow[];

  return (
    <>
      <AdminHeader title={`${site.shortName} dashboard`} email={email} current="pipeline" />

      {role === "admin" && (
        <div className="mt-10">
          <SystemStatus />
        </div>
      )}

      <div className="mt-12 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-semibold">Pipeline</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Drag a job to the next stage, or use its menu. Moving it to Done sends the review request and other follow-ups
            that are switched on, after their wait. Move it back before then to cancel them.
          </p>
        </div>
        <Link href="/admin/contacts#add" className="text-sm font-medium text-accent underline underline-offset-4">
          Add a customer or job
        </Link>
      </div>

      {leadsError && (
        <p role="alert" className="mt-6 rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          Couldn&apos;t load leads: {leadsError.message}
        </p>
      )}

      <div className="mt-6">
        <PipelineBoard leads={board} closedLimit={CLOSED_LIMIT} />
      </div>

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
