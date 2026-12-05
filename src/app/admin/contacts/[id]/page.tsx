import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { AdminHeader } from "@/app/admin/admin-header";
import { deleteNote } from "@/app/admin/contacts/actions";
import { EditContactForm, NewJobForm, NoteForm } from "@/app/admin/contacts/forms";
import { StageSelect } from "@/app/admin/stage-select";
import { requireStaff } from "@/lib/admin-auth";
import {
  SOURCE_LABELS,
  displayName,
  type Booking,
  type Contact,
  type ContactNote,
  type Lead,
  type MessageRow,
} from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export default function ContactPage({ params }: PageProps<"/admin/contacts/[id]">) {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <ContactDetail params={params} />
    </Suspense>
  );
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  timeZone: site.timeZone,
});
const dayFmt = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: site.timeZone });

type Entry = { id: string; at: string; label: string; body?: string | null; note?: ContactNote };

/** Merge several result lists, dropping rows that came back from more than one query. */
function unique<T extends { id: string }>(...lists: (T[] | null | undefined)[]) {
  const seen = new Map<string, T>();
  for (const list of lists) for (const row of list ?? []) seen.set(row.id, row);
  return [...seen.values()];
}

function messageLabel(m: MessageRow) {
  const what = m.channel === "sms" ? "Text" : "Email";
  const kind = m.kind.replaceAll("_", " ");
  if (m.direction === "inbound") return `${what} from them`;
  return `${what} sent${m.status === "failed" ? " (failed)" : m.status === "skipped" ? " (not sent)" : ""} · ${kind}`;
}

async function ContactDetail({ params }: { params: PageProps<"/admin/contacts/[id]">["params"] }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { supabase, email } = await requireStaff();

  const { data: contactData } = await supabase
    .from("contacts")
    .select("id, created_at, updated_at, name, email, phone")
    .eq("id", id)
    .maybeSingle();
  const contact = contactData as Contact | null;
  if (!contact) notFound();

  const { data: leadData } = await supabase
    .from("leads")
    .select("id, created_at, name, email, phone, message, source, stage, sms_consent, contact_id, completed_at")
    .eq("contact_id", id)
    .order("created_at", { ascending: false });
  const jobs = (leadData ?? []) as Lead[];
  const leadIds = jobs.map((l) => l.id);
  const addresses = [contact.phone, contact.email].filter((a): a is string => Boolean(a));

  // History: everything linked to their jobs, plus anything sent to or from their phone/email.
  const msgCols = "id, created_at, channel, direction, kind, to_address, from_address, body, status";
  const bookingCols = "id, title, name, email, phone, lead_id, starts_at, status";
  const none = Promise.resolve({ data: [] as never[] });
  const [m1, m2, m3, b1, b2, b3, notesRes] = await Promise.all([
    leadIds.length ? supabase.from("messages").select(msgCols).in("lead_id", leadIds).limit(300) : none,
    addresses.length ? supabase.from("messages").select(msgCols).in("to_address", addresses).limit(300) : none,
    contact.phone ? supabase.from("messages").select(msgCols).eq("from_address", contact.phone).limit(300) : none,
    leadIds.length ? supabase.from("bookings").select(bookingCols).in("lead_id", leadIds).limit(100) : none,
    contact.email ? supabase.from("bookings").select(bookingCols).eq("email", contact.email).limit(100) : none,
    contact.phone ? supabase.from("bookings").select(bookingCols).eq("phone", contact.phone).limit(100) : none,
    supabase.from("contact_notes").select("id, created_at, contact_id, lead_id, body, author_email").eq("contact_id", id).order("created_at", { ascending: false }).limit(200),
  ]);
  const messages = unique<MessageRow>(m1.data as MessageRow[], m2.data as MessageRow[], m3.data as MessageRow[]);
  const bookings = unique<Booking>(b1.data as Booking[], b2.data as Booking[], b3.data as Booking[]);
  const notes = (notesRes.data ?? []) as ContactNote[];

  const timeline: Entry[] = [
    ...jobs.map((l) => ({
      id: `lead-${l.id}`,
      at: l.created_at,
      label: `New enquiry · ${SOURCE_LABELS[l.source] ?? l.source}`,
      body: l.message,
    })),
    ...jobs
      .filter((l) => l.completed_at)
      .map((l) => ({ id: `done-${l.id}`, at: l.completed_at!, label: "Job marked Done" })),
    ...messages.map((m) => ({ id: `msg-${m.id}`, at: m.created_at, label: messageLabel(m), body: m.body })),
    ...bookings.map((b) => ({
      id: `booking-${b.id}`,
      at: b.starts_at,
      label: `Appointment ${b.status === "booked" ? "booked" : b.status} for ${dateFmt.format(new Date(b.starts_at))}`,
      body: b.title,
    })),
    ...notes.map((n) => ({ id: `note-${n.id}`, at: n.created_at, label: `Note${n.author_email ? ` by ${n.author_email}` : ""}`, body: n.body, note: n })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  return (
    <>
      <AdminHeader title={displayName(contact)} email={email} current="contacts" />
      <p className="mt-4 text-sm">
        <Link href="/admin/contacts" className="text-muted-foreground underline underline-offset-4">
          ← All customers
        </Link>
      </p>

      <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-8">
          <section className="rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {contact.phone && (
                <a className="text-accent underline underline-offset-4" href={`tel:${contact.phone}`}>
                  {formatPhone(contact.phone)}
                </a>
              )}
              {contact.email && (
                <a className="text-accent underline underline-offset-4" href={`mailto:${contact.email}`}>
                  {contact.email}
                </a>
              )}
            </p>
            <p className="mt-2 font-mono text-xs text-muted-foreground">Customer since {dayFmt.format(new Date(contact.created_at))}</p>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">Edit details</summary>
              <div className="mt-4">
                <EditContactForm contact={contact} />
              </div>
            </details>
          </section>

          <section>
            <h2 className="font-display text-2xl font-semibold">Jobs</h2>
            {jobs.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No jobs yet.</p>
            ) : (
              <ul className="mt-4 space-y-3">
                {jobs.map((l) => (
                  <li key={l.id} className="rounded-2xl border border-border bg-card p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <p className="font-mono text-xs text-muted-foreground">
                        {SOURCE_LABELS[l.source] ?? l.source} · <time dateTime={l.created_at}>{dateFmt.format(new Date(l.created_at))}</time>
                      </p>
                      <StageSelect id={l.id} stage={l.stage} />
                    </div>
                    {l.message && <p className="mt-2 whitespace-pre-line text-sm text-muted-foreground">{l.message}</p>}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 rounded-2xl border border-dashed border-border p-4">
              <NewJobForm contactId={contact.id} />
            </div>
          </section>
        </div>

        <section>
          <h2 className="font-display text-2xl font-semibold">History</h2>
          <div className="mt-4">
            <NoteForm contactId={contact.id} />
          </div>
          {timeline.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ol className="mt-6 space-y-4 border-l border-border pl-5">
              {timeline.map((e) => (
                <li key={e.id} className="relative">
                  <span aria-hidden className="absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full border-2 border-background bg-accent" />
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="text-sm font-medium">{e.label}</p>
                    <time className="font-mono text-xs text-muted-foreground" dateTime={e.at}>
                      {dateFmt.format(new Date(e.at))}
                    </time>
                  </div>
                  {e.body && (
                    <p className={e.note ? "mt-1 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm" : "mt-1 whitespace-pre-line text-sm text-muted-foreground"}>
                      {e.body}
                    </p>
                  )}
                  {e.note && (
                    <form action={deleteNote} className="mt-1">
                      <input type="hidden" name="id" value={e.note.id} />
                      <input type="hidden" name="contactId" value={contact.id} />
                      <button type="submit" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-destructive">
                        Delete note
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </>
  );
}
