import { notFound } from "next/navigation";
import { Suspense } from "react";

import { AdminHeader } from "@/app/admin/admin-header";
import { requireStaff } from "@/lib/admin-auth";
import { formatMoney } from "@/lib/crm";
import { SOURCE_LABELS } from "@/lib/leads";
import { site } from "@/site.config";

export default function ReportsPage() {
  return (
    <Suspense fallback={<p className="text-muted-foreground">Loading…</p>}>
      <Reports />
    </Suspense>
  );
}

const MONTHS = 12;
/** Sent to the business, or automatic receipts: not a reply to the customer. */
const NOT_REPLIES = new Set(["new_lead_alert", "form_confirmation", "inbound_forward", "task_digest", "monthly_report", "owner_alert", "stale_lead"]);

const monthKey = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: site.timeZone, year: "numeric", month: "2-digit" }).format(new Date(iso));
const monthLabel = (key: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${key}-15T00:00:00Z`));

function median(values: number[]) {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function duration(ms: number | null) {
  if (ms == null) return "–";
  const min = ms / 60000;
  if (min < 1) return "under 1 min";
  if (min < 60) return `${Math.round(min)} min`;
  const h = min / 60;
  if (h < 48) return `${h < 10 ? h.toFixed(1) : Math.round(h)} h`;
  return `${Math.round(h / 24)} days`;
}

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "–");

type LeadRow = { id: string; created_at: string; source: string; stage: string; completed_at: string | null; amount_cents: number | null };

/**
 * Leads by source, win rate, revenue and reply speed for the last 12 months.
 * Paid upgrade (site.crm.reports). Computed here from the raw rows: a local business has
 * hundreds of leads a year, not millions, so this stays fast and needs no extra tables.
 */
async function Reports() {
  const { supabase, email } = await requireStaff();
  if (!site.crm.reports.enabled) notFound();

  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - (MONTHS - 1), 1).toISOString();
  const none = Promise.resolve({ data: [] as never[] });
  const [createdRes, doneRes, msgRes, paidRes] = await Promise.all([
    supabase.from("leads").select("id, created_at, source, stage, completed_at, amount_cents").gte("created_at", start).limit(5000),
    supabase.from("leads").select("id, created_at, source, stage, completed_at, amount_cents").eq("stage", "completed").gte("completed_at", start).limit(5000),
    supabase
      .from("messages")
      .select("lead_id, created_at, kind")
      .eq("direction", "outbound")
      .eq("status", "sent")
      .not("lead_id", "is", null)
      .gte("created_at", start)
      .order("created_at")
      .limit(10000),
    site.crm.quotes.enabled ? supabase.from("quotes").select("total_cents, paid_at").eq("status", "paid").gte("paid_at", start).limit(5000) : none,
  ]);
  const created = (createdRes.data ?? []) as LeadRow[];
  const done = (doneRes.data ?? []) as LeadRow[];
  const msgs = (msgRes.data ?? []) as { lead_id: string; created_at: string; kind: string }[];
  const paid = (paidRes.data ?? []) as { total_cents: number; paid_at: string }[];

  // First reply of any kind, and first reply written by a person (inbox), per lead.
  const firstAny = new Map<string, string>();
  const firstPersonal = new Map<string, string>();
  for (const m of msgs) {
    if (NOT_REPLIES.has(m.kind)) continue;
    if (!firstAny.has(m.lead_id)) firstAny.set(m.lead_id, m.created_at);
    if (m.kind === "inbox" && !firstPersonal.has(m.lead_id)) firstPersonal.set(m.lead_id, m.created_at);
  }
  const replyMs = (l: LeadRow, map: Map<string, string>) => {
    const at = map.get(l.id);
    return at ? new Date(at).getTime() - new Date(l.created_at).getTime() : null;
  };

  const keys = Array.from({ length: MONTHS }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() - i, 15).toISOString()));
  const months = keys.map((key) => {
    const leads = created.filter((l) => monthKey(l.created_at) === key);
    const won = leads.filter((l) => l.stage === "completed").length;
    const lost = leads.filter((l) => l.stage === "lost").length;
    const revenue = done.filter((l) => monthKey(l.completed_at!) === key).reduce((s, l) => s + (l.amount_cents ?? 0), 0);
    const invoices = paid.filter((q) => monthKey(q.paid_at) === key).reduce((s, q) => s + q.total_cents, 0);
    const replies = leads.map((l) => replyMs(l, firstAny)).filter((v): v is number => v != null && v >= 0);
    return { key, leads: leads.length, won, lost, revenue, invoices, reply: median(replies) };
  });

  const totalWon = created.filter((l) => l.stage === "completed").length;
  const totalLost = created.filter((l) => l.stage === "lost").length;
  const totalRevenue = months.reduce((s, m) => s + m.revenue, 0);
  const totalInvoices = months.reduce((s, m) => s + m.invoices, 0);
  const anyReply = median(created.map((l) => replyMs(l, firstAny)).filter((v): v is number => v != null && v >= 0));
  const personalReply = median(created.map((l) => replyMs(l, firstPersonal)).filter((v): v is number => v != null && v >= 0));

  const sources = Object.entries(
    created.reduce<Record<string, { leads: number; won: number }>>((acc, l) => {
      const s = (acc[l.source] ??= { leads: 0, won: 0 });
      s.leads++;
      if (l.stage === "completed") s.won++;
      return acc;
    }, {}),
  ).sort((a, b) => b[1].leads - a[1].leads);

  const cards = [
    { label: "Leads, last 12 months", value: String(created.length) },
    { label: "Win rate", value: pct(totalWon, totalWon + totalLost), note: `${totalWon} won, ${totalLost} lost` },
    { label: "Revenue from Done jobs", value: formatMoney(totalRevenue, true), note: site.crm.quotes.enabled ? `${formatMoney(totalInvoices, true)} in paid invoices` : undefined },
    { label: "Typical first reply", value: duration(anyReply), note: site.crm.inbox.enabled ? `Your own: ${duration(personalReply)}` : undefined },
  ];

  return (
    <>
      <AdminHeader title="Reports" email={email} current="reports" />

      <dl className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-border bg-card p-4">
            <dt className="font-mono text-xs text-muted-foreground">{c.label}</dt>
            <dd className="mt-1 font-display text-2xl font-semibold tabular-nums">{c.value}</dd>
            {c.note && <dd className="mt-0.5 text-xs text-muted-foreground">{c.note}</dd>}
          </div>
        ))}
      </dl>

      <section aria-labelledby="by-month" className="mt-12">
        <h2 id="by-month" className="font-display text-2xl font-semibold">
          By month
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Win rate counts leads from that month that ended Done or Lost. Revenue is the job value of jobs marked Done that month.
          First reply is the middle time from a lead arriving to the first text or email they got (automatic or yours).
        </p>
        <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-card">
          <table className="w-full min-w-[36rem] text-sm tabular-nums">
            <thead className="text-left font-mono text-xs text-muted-foreground">
              <tr className="border-b border-border">
                <th scope="col" className="px-4 py-2 font-normal">Month</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Leads</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Won / lost</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Win rate</th>
                <th scope="col" className="px-4 py-2 text-right font-normal">Revenue</th>
                {site.crm.quotes.enabled && <th scope="col" className="px-4 py-2 text-right font-normal">Invoices paid</th>}
                <th scope="col" className="px-4 py-2 text-right font-normal">First reply</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {months.map((m) => (
                <tr key={m.key}>
                  <th scope="row" className="px-4 py-2 text-left font-medium">{monthLabel(m.key)}</th>
                  <td className="px-4 py-2 text-right">{m.leads}</td>
                  <td className="px-4 py-2 text-right">{m.won} / {m.lost}</td>
                  <td className="px-4 py-2 text-right">{pct(m.won, m.won + m.lost)}</td>
                  <td className="px-4 py-2 text-right">{m.revenue ? formatMoney(m.revenue, true) : "–"}</td>
                  {site.crm.quotes.enabled && <td className="px-4 py-2 text-right">{m.invoices ? formatMoney(m.invoices, true) : "–"}</td>}
                  <td className="px-4 py-2 text-right">{duration(m.reply)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-labelledby="by-source" className="mt-12">
        <h2 id="by-source" className="font-display text-2xl font-semibold">
          Where leads come from
        </h2>
        {sources.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">No leads in the last 12 months.</p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-2xl border border-border bg-card">
            <table className="w-full min-w-[28rem] text-sm tabular-nums">
              <thead className="text-left font-mono text-xs text-muted-foreground">
                <tr className="border-b border-border">
                  <th scope="col" className="px-4 py-2 font-normal">Source</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Leads</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Share</th>
                  <th scope="col" className="px-4 py-2 text-right font-normal">Became jobs done</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sources.map(([source, s]) => (
                  <tr key={source}>
                    <th scope="row" className="px-4 py-2 text-left font-medium">{SOURCE_LABELS[source] ?? source}</th>
                    <td className="px-4 py-2 text-right">{s.leads}</td>
                    <td className="px-4 py-2 text-right">{pct(s.leads, created.length)}</td>
                    <td className="px-4 py-2 text-right">{pct(s.won, s.leads)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
