import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";

import { AdminHeader } from "@/app/admin/admin-header";
import { deleteNote } from "@/app/admin/contacts/actions";
import { EditContactForm, NewJobForm, NoteForm } from "@/app/admin/contacts/forms";
import { JobAmountForm, MessageComposer, QuoteActions, QuoteBuilder, TaskForm } from "@/app/admin/crm-forms";
import { StageSelect } from "@/app/admin/stage-select";
import { TaskList } from "@/app/admin/task-list";
import { Badge } from "@/components/ui/badge";
import { requireStaff } from "@/lib/admin-auth";
import { QUOTE_STATUS_LABELS, formatMoney, quoteLabel, type ContactStats, type Quote, type Task } from "@/lib/crm";
import { canTextContact } from "@/lib/crm-server";
import { localDate } from "@/lib/hours";
import {
  SOURCE_LABELS,
  STAGE_LABELS,
  displayName,
  type Booking,
  type Contact,
  type ContactNote,
  type Lead,
  type MessageRow,
} from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { bookingLink, fill, hasReviewLink } from "@/lib/template";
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

type Entry = { id: string; at: string; label: string; body?: string | null; note?: ContactNote; inbound?: boolean };
type FullContact = Contact & { tags: string[] };
type Job = Lead & { amount_cents: number | null };

/** Merge several result lists, dropping rows that came back from more than one query. */
function unique<T extends { id: string }>(...lists: (T[] | null | undefined)[]) {
  const seen = new Map<string, T>();
  for (const list of lists) for (const row of list ?? []) seen.set(row.id, row);
  return [...seen.values()];
}

function messageLabel(m: MessageRow) {
  const what = m.channel === "sms" ? "Text" : "Email";
  if (m.direction === "inbound") return `${what} from them`;
  const by = m.kind === "inbox" ? "you" : m.kind.replaceAll("_", " ");
  return `${what} sent${m.status === "failed" ? " (failed)" : m.status === "skipped" ? " (not sent)" : ""} · ${by}`;
}

async function ContactDetail({ params }: { params: PageProps<"/admin/contacts/[id]">["params"] }) {
  const { id } = await params;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const { supabase, email } = await requireStaff();

  const { data: contactData } = await supabase
    .from("contacts")
    .select("id, created_at, updated_at, name, email, phone, tags")
    .eq("id", id)
    .maybeSingle();
  const contact = contactData as FullContact | null;
  if (!contact) notFound();

  const { data: leadData } = await supabase
    .from("leads")
    .select("id, created_at, name, email, phone, message, source, stage, sms_consent, contact_id, completed_at, amount_cents")
    .eq("contact_id", id)
    .order("created_at", { ascending: false });
  const jobs = (leadData ?? []) as Job[];
  const leadIds = jobs.map((l) => l.id);

  // History: messages are linked to the customer by the database; bookings by job, email or phone.
  const msgCols = "id, created_at, channel, direction, kind, to_address, from_address, body, status";
  const bookingCols = "id, title, name, email, phone, lead_id, starts_at, status";
  const none = Promise.resolve({ data: [] as never[] });
  const [messagesRes, b1, b2, b3, notesRes, tasksRes, statsRes, quotesRes, canText] = await Promise.all([
    supabase.from("messages").select(msgCols).eq("contact_id", id).order("created_at", { ascending: false }).limit(300),
    leadIds.length ? supabase.from("bookings").select(bookingCols).in("lead_id", leadIds).limit(100) : none,
    contact.email ? supabase.from("bookings").select(bookingCols).eq("email", contact.email).limit(100) : none,
    contact.phone ? supabase.from("bookings").select(bookingCols).eq("phone", contact.phone).limit(100) : none,
    supabase.from("contact_notes").select("id, created_at, contact_id, lead_id, body, author_email").eq("contact_id", id).order("created_at", { ascending: false }).limit(200),
    supabase.from("tasks").select("id, created_at, contact_id, lead_id, title, due_at, done_at, author_email").eq("contact_id", id).order("due_at").limit(100),
    supabase.from("contact_stats").select("contact_id, jobs, jobs_done, lifetime_cents, last_visit_at").eq("contact_id", id).maybeSingle(),
    site.crm.quotes.enabled
      ? supabase
          .from("quotes")
          .select("id, number, created_at, contact_id, lead_id, items, tax_cents, total_cents, note, status, invoice_url, sent_at, invoiced_at, paid_at")
          .eq("contact_id", id)
          .order("created_at", { ascending: false })
          .limit(50)
      : none,
    site.crm.inbox.enabled ? canTextContact(supabase, id, contact.phone) : Promise.resolve(false),
  ]);
  const messages = (messagesRes.data ?? []) as MessageRow[];
  const bookings = unique<Booking>(b1.data as Booking[], b2.data as Booking[], b3.data as Booking[]);
  const notes = (notesRes.data ?? []) as ContactNote[];
  const tasks = (tasksRes.data ?? []) as Task[];
  const stats = statsRes.data as ContactStats | null;
  const quotes = (quotesRes.data ?? []) as Quote[];
  const openTasks = tasks.filter((t) => !t.done_at);
  const doneTasks = tasks.filter((t) => t.done_at).slice(-5);

  const timeline: Entry[] = [
    ...jobs.map((l) => ({
      id: `lead-${l.id}`,
      at: l.created_at,
      label: `New enquiry · ${SOURCE_LABELS[l.source] ?? l.source}`,
      body: l.message,
    })),
    ...jobs
      .filter((l) => l.completed_at)
      .map((l) => ({ id: `done-${l.id}`, at: l.completed_at!, label: `Job marked Done${l.amount_cents ? ` · ${formatMoney(l.amount_cents)}` : ""}` })),
    ...messages.map((m) => ({ id: `msg-${m.id}`, at: m.created_at, label: messageLabel(m), body: m.body, inbound: m.direction === "inbound" })),
    ...bookings.map((b) => ({
      id: `booking-${b.id}`,
      at: b.starts_at,
      label: `Appointment ${b.status === "booked" ? "booked" : b.status} for ${dateFmt.format(new Date(b.starts_at))}`,
      body: b.title,
    })),
    ...quotes
      .filter((q) => q.paid_at)
      .map((q) => ({ id: `paid-${q.id}`, at: q.paid_at!, label: `${quoteLabel(q)} paid · ${formatMoney(q.total_cents)}` })),
    ...notes.map((n) => ({ id: `note-${n.id}`, at: n.created_at, label: `Note${n.author_email ? ` by ${n.author_email}` : ""}`, body: n.body, note: n })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const openJobs = jobs.filter((j) => j.stage !== "completed" && j.stage !== "lost");
  const jobLabel = (j: Job) => `${STAGE_LABELS[j.stage]} · ${(j.message ?? SOURCE_LABELS[j.source] ?? "Job").slice(0, 40)} (${dayFmt.format(new Date(j.created_at))})`;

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
            {contact.tags.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-1.5">
                {contact.tags.map((t) => (
                  <li key={t}>
                    <Link href={`/admin/contacts?tag=${encodeURIComponent(t)}`}>
                      <Badge className="py-0.5">{t}</Badge>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <dl className="mt-4 grid grid-cols-3 gap-3 text-sm">
              <div>
                <dt className="font-mono text-xs text-muted-foreground">Lifetime value</dt>
                <dd className="mt-0.5 font-medium">{formatMoney(stats?.lifetime_cents ?? 0, true)}</dd>
              </div>
              <div>
                <dt className="font-mono text-xs text-muted-foreground">Jobs done</dt>
                <dd className="mt-0.5 font-medium">
                  {stats?.jobs_done ?? 0} of {stats?.jobs ?? jobs.length}
                </dd>
              </div>
              <div>
                <dt className="font-mono text-xs text-muted-foreground">Last visit</dt>
                <dd className="mt-0.5 font-medium">{stats?.last_visit_at ? dayFmt.format(new Date(stats.last_visit_at)) : "None yet"}</dd>
              </div>
            </dl>
            <p className="mt-3 font-mono text-xs text-muted-foreground">Customer since {dayFmt.format(new Date(contact.created_at))}</p>
            <details className="mt-4">
              <summary className="cursor-pointer text-sm font-medium">Edit details and tags</summary>
              <div className="mt-4">
                <EditContactForm contact={contact} />
              </div>
            </details>
          </section>

          <section aria-labelledby="tasks-heading">
            <h2 id="tasks-heading" className="font-display text-2xl font-semibold">
              Tasks
            </h2>
            <div className="mt-4 space-y-4">
              <TaskList tasks={[...openTasks, ...doneTasks]} empty="No tasks for this customer." />
              <div className="rounded-2xl border border-dashed border-border p-4">
                <TaskForm contactId={contact.id} today={localDate()} tomorrow={localDate(1)} />
              </div>
            </div>
          </section>

          <section aria-labelledby="jobs-heading">
            <h2 id="jobs-heading" className="font-display text-2xl font-semibold">
              Jobs
            </h2>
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
                    <div className="mt-3">
                      <JobAmountForm leadId={l.id} cents={l.amount_cents} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 rounded-2xl border border-dashed border-border p-4">
              <NewJobForm contactId={contact.id} />
            </div>
          </section>

          {site.crm.quotes.enabled && (
            <section aria-labelledby="quotes-heading">
              <h2 id="quotes-heading" className="font-display text-2xl font-semibold">
                Quotes and invoices
              </h2>
              {quotes.length > 0 && (
                <ul className="mt-4 space-y-3">
                  {quotes.map((q) => (
                    <li key={q.id} className="rounded-2xl border border-border bg-card p-4 text-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <p className="font-medium">
                          {quoteLabel(q)} · {formatMoney(q.total_cents)}
                        </p>
                        <Badge className={q.status === "paid" ? "border-success text-success" : q.status === "invoiced" ? "border-warning text-warning" : undefined}>
                          {QUOTE_STATUS_LABELS[q.status]}
                        </Badge>
                      </div>
                      <ul className="mt-2 text-muted-foreground">
                        {q.items.map((i, n) => (
                          <li key={n}>
                            {i.description}
                            {i.quantity !== 1 ? ` × ${i.quantity}` : ""} · {formatMoney(Math.round(i.quantity * i.unit_cents))}
                          </li>
                        ))}
                      </ul>
                      {q.invoice_url && (
                        <p className="mt-2">
                          <a href={q.invoice_url} target="_blank" rel="noreferrer" className="text-accent underline underline-offset-4">
                            Stripe invoice link
                          </a>
                          <span className="text-muted-foreground"> (send it by text if they have no email)</span>
                        </p>
                      )}
                      <div className="mt-3">
                        <QuoteActions id={q.id} status={q.status} hasInvoice={Boolean(q.invoice_url)} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              <details className="mt-4 rounded-2xl border border-dashed border-border p-4" open={quotes.length === 0}>
                <summary className="cursor-pointer text-sm font-medium">New quote</summary>
                <div className="mt-4">
                  <QuoteBuilder
                    contactId={contact.id}
                    jobs={(openJobs.length ? openJobs : jobs).slice(0, 10).map((j) => ({ id: j.id, label: jobLabel(j) }))}
                    taxRatePercent={site.crm.quotes.taxRatePercent}
                  />
                </div>
              </details>
            </section>
          )}
        </div>

        <section aria-labelledby="history-heading">
          <h2 id="history-heading" className="font-display text-2xl font-semibold">
            {site.crm.inbox.enabled ? "Messages and history" : "History"}
          </h2>
          {site.crm.inbox.enabled && (
            <div className="mt-4 rounded-2xl border border-border bg-card p-4">
              <MessageComposer
                contactId={contact.id}
                canText={canText}
                hasEmail={Boolean(contact.email)}
                replies={site.crm.savedReplies.filter((r) => hasReviewLink() || !r.text.includes("{review}")).map((r) => ({ label: r.label, text: fill(r.text, { name: contact.name, link: bookingLink() }) }))}
              />
            </div>
          )}
          <div className="mt-4">
            <NoteForm contactId={contact.id} />
          </div>
          {timeline.length === 0 ? (
            <p className="mt-6 text-sm text-muted-foreground">Nothing yet.</p>
          ) : (
            <ol className="mt-6 space-y-4 border-l border-border pl-5">
              {timeline.map((e) => (
                <li key={e.id} className="relative">
                  <span
                    aria-hidden
                    className={`absolute top-1.5 -left-[1.6rem] size-2.5 rounded-full border-2 border-background ${e.inbound ? "bg-success" : "bg-accent"}`}
                  />
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <p className="text-sm font-medium">{e.label}</p>
                    <time className="font-mono text-xs text-muted-foreground" dateTime={e.at}>
                      {dateFmt.format(new Date(e.at))}
                    </time>
                  </div>
                  {e.body && (
                    <p
                      className={
                        e.note || e.inbound
                          ? "mt-1 whitespace-pre-line rounded-lg bg-muted px-3 py-2 text-sm"
                          : "mt-1 whitespace-pre-line text-sm text-muted-foreground"
                      }
                    >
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
