import { SOURCE_LABELS } from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

const b = site.brand;
const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const linkify = (s: string) => esc(s).replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:${b.accent}">${u}</a>`);

const shell = (body: string) => `<!doctype html><html><body style="margin:0;background:${b.paper};font-family:Arial,sans-serif;color:${b.ink}">
<div style="max-width:560px;margin:0 auto;padding:32px 24px">
<p style="font-weight:700;font-size:20px;margin:0 0 24px">${esc(site.name)}</p>
${body}
<p style="margin-top:32px;font-size:12px;color:${b.muted}">${esc(site.name)} · ${esc(formatPhone(site.phone))} · ${esc(site.url.replace(/^https?:\/\//, ""))}</p>
</div></body></html>`;

type LeadLike = { name: string | null; email: string | null; phone: string | null; message: string | null; source: string };

/** Alert to the business about a new lead. */
export function newLeadEmail(lead: LeadLike) {
  const who = lead.name || (lead.phone ? formatPhone(lead.phone) : lead.email) || "someone";
  const rows: [string, string | null][] = [
    ["Name", lead.name],
    ["Email", lead.email],
    ["Phone", lead.phone ? formatPhone(lead.phone) : null],
    ["From", SOURCE_LABELS[lead.source] ?? lead.source],
  ];
  return {
    subject: `New lead: ${who}`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 16px">New lead</h1>
<table style="border-collapse:collapse;font-size:14px">${rows
      .filter(([, v]) => v)
      .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:${b.muted}">${k}</td><td>${esc(v!)}</td></tr>`)
      .join("")}</table>
${lead.message ? `<p style="white-space:pre-wrap;background:#fff;border:1px solid ${b.border};border-radius:12px;padding:16px;font-size:14px">${esc(lead.message)}</p>` : ""}
<p style="font-size:14px"><a href="${site.url}/admin" style="color:${b.accent}">See all leads</a></p>`),
  };
}

/** Confirmation to the person who filled in the form. */
export function contactConfirmationEmail(lead: LeadLike) {
  const first = lead.name?.split(" ")[0] || "there";
  return {
    subject: `Thanks, ${first}. We got your message`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 16px">Thanks, ${esc(first)}!</h1>
<p style="font-size:15px;line-height:1.6">We got your message and we'll get back to you soon.</p>
<p style="font-size:15px;line-height:1.6">Need us sooner? Call <a href="tel:${site.phone}" style="color:${b.accent}">${esc(formatPhone(site.phone))}</a>.</p>
<p style="font-size:15px;line-height:1.6">– ${esc(site.owner)}, ${esc(site.name)}</p>`),
  };
}

/** Forward of a text someone sent to the business number. */
export function inboundTextEmail(from: string, body: string) {
  return {
    subject: `New text from ${formatPhone(from)}`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 16px">New text message</h1>
<p style="font-size:14px;color:${b.muted}">From <a href="sms:${esc(from)}" style="color:${b.accent}">${esc(formatPhone(from))}</a>. Reply from your phone by texting them back.</p>
<p style="white-space:pre-wrap;background:#fff;border:1px solid ${b.border};border-radius:12px;padding:16px;font-size:14px">${esc(body)}</p>`),
  };
}

/** Email version of an automation text, for leads we can't text. */
export function automationEmail(text: string) {
  return shell(`<p style="font-size:15px;line-height:1.6">${linkify(text)}</p>
<p style="font-size:15px;line-height:1.6">– ${esc(site.owner)}, ${esc(site.name)}</p>`);
}

/** A message staff wrote in /admin. Replies go to the business inbox (replyTo). */
export function personalEmail(text: string) {
  return shell(`<p style="font-size:15px;line-height:1.6;white-space:pre-wrap">${linkify(text)}</p>
<p style="font-size:15px;line-height:1.6">– ${esc(site.name)}</p>`);
}

type QuoteLike = { number: number; items: { description: string; quantity: number; unit_cents: number }[]; tax_cents: number; total_cents: number; note: string | null };
const money = (c: number) => `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** A quote for the customer to look over before they're invoiced. */
export function quoteEmail(q: QuoteLike, name: string | null) {
  const label = `Quote #${String(q.number).padStart(4, "0")}`;
  const rows = q.items
    .map(
      (i) =>
        `<tr><td style="padding:8px 0;border-bottom:1px solid ${b.border}">${esc(i.description)}${i.quantity !== 1 ? ` × ${i.quantity}` : ""}</td><td style="padding:8px 0;border-bottom:1px solid ${b.border};text-align:right">${money(Math.round(i.quantity * i.unit_cents))}</td></tr>`,
    )
    .join("");
  return {
    subject: `${label} from ${site.shortName}`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 8px">${esc(label)}</h1>
<p style="font-size:15px;line-height:1.6">Hi ${esc(name?.split(/\s+/)[0] || "there")}, here's your quote from ${esc(site.name)}.</p>
<table style="width:100%;border-collapse:collapse;font-size:14px">${rows}
${q.tax_cents ? `<tr><td style="padding:8px 0;color:${b.muted}">Tax</td><td style="padding:8px 0;text-align:right">${money(q.tax_cents)}</td></tr>` : ""}
<tr><td style="padding:12px 0;font-weight:700">Total</td><td style="padding:12px 0;text-align:right;font-weight:700">${money(q.total_cents)}</td></tr></table>
${q.note ? `<p style="font-size:14px;line-height:1.6;white-space:pre-wrap;color:${b.muted}">${esc(q.note)}</p>` : ""}
<p style="font-size:15px;line-height:1.6">Questions, or ready to go ahead? Just reply to this email or call ${esc(formatPhone(site.phone))}.</p>`),
  };
}

/** Daily to-do email to the business. */
export function taskDigestEmail(tasks: { title: string; due: string; who: string | null; overdue: boolean }[], adminUrl: string) {
  const list = tasks
    .map(
      (t) =>
        `<li style="margin:0 0 10px">${t.overdue ? `<strong style="color:#b42318">Overdue · </strong>` : ""}${esc(t.title)}${t.who ? ` <span style="color:${b.muted}">(${esc(t.who)})</span>` : ""}<br><span style="font-size:12px;color:${b.muted}">${esc(t.due)}</span></li>`,
    )
    .join("");
  return {
    subject: `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} for today`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 16px">Today's to-do list</h1>
<ul style="padding-left:18px;font-size:15px;line-height:1.5">${list}</ul>
<p><a href="${esc(adminUrl)}" style="color:${b.accent}">Open your dashboard</a></p>`),
  };
}

type ReportLike = {
  label: string;
  leads: number;
  leadsPrevMonth: number;
  leadsBySource: { label: string; count: number }[];
  jobsDone: number;
  revenueCents: number | null;
  bookings: number | null;
  reviewRequests: number | null;
  missedCallsCaught: number | null;
  autoReplies: number | null;
  textsSent: number | null;
  chatMessages: number | null;
  sinceLaunch: {
    month: number;
    partial: boolean;
    launchedOn: string;
    rows: { label: string; before: string; now: string; note?: string }[];
  } | null;
};

/** "Since we launched": the owner's pre-launch numbers next to last month's. */
function sinceLaunchBlock(s: NonNullable<ReportLike["sinceLaunch"]>) {
  const cell = `padding:10px 12px;border:1px solid ${b.border};background:#fff;vertical-align:top`;
  const head = `padding:6px 12px;text-align:left;font-size:12px;font-weight:400;color:${b.muted}`;
  const rows = s.rows
    .map(
      (r) =>
        `<tr><th scope="row" style="${cell};text-align:left">${esc(r.label)}</th><td style="${cell};color:${b.muted}">${esc(r.before)}</td><td style="${cell}"><strong>${esc(r.now)}</strong>${r.note ? `<br><span style="font-size:12px;color:${b.muted}">${esc(r.note)}</span>` : ""}</td></tr>`,
    )
    .join("");
  return `<h2 style="font-size:18px;margin:28px 0 4px">Since we launched</h2>
<p style="font-size:13px;line-height:1.5;color:${b.muted};margin:0 0 10px">Month ${s.month} since your new site went live on ${esc(s.launchedOn)}${s.partial ? " (a partial month)" : ""}. "Before" is what you told us at the start.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px"><tr><th style="${head}"></th><th style="${head}">Before</th><th style="${head}">Now</th></tr>${rows}</table>`;
}

/** Monthly results email to the business: what came in and what ran for them last month. */
export function monthlyReportEmail(r: ReportLike, smsCap: number, adminUrl: string) {
  const diff = r.leads - r.leadsPrevMonth;
  const trend = r.leadsPrevMonth === 0 ? "" : diff === 0 ? "same as the month before" : `${diff > 0 ? "up" : "down"} ${Math.abs(diff)} from the month before`;
  const stat = (value: string, name: string, note = "") =>
    `<td style="width:50%;padding:12px;border:1px solid ${b.border};background:#fff;vertical-align:top"><div style="font-size:26px;font-weight:700">${esc(value)}</div><div style="font-size:13px;color:${b.muted}">${esc(name)}${note ? `<br>${esc(note)}` : ""}</div></td>`;
  const n = (x: number) => x.toLocaleString("en-US");
  const cells = [
    stat(n(r.leads), "new leads", trend),
    stat(n(r.jobsDone), "jobs done", r.revenueCents != null ? `${money(r.revenueCents)} recorded` : ""),
    // Lines for modules that are off come through as null and are left out.
    ...(r.bookings != null ? [stat(n(r.bookings), "online bookings")] : []),
    ...(r.reviewRequests != null ? [stat(n(r.reviewRequests), "review requests sent")] : []),
    ...(r.missedCallsCaught != null ? [stat(n(r.missedCallsCaught), "missed calls texted back")] : []),
    ...(r.autoReplies != null ? [stat(n(r.autoReplies), "instant replies and follow-ups")] : []),
    ...(r.textsSent != null ? [stat(`${n(r.textsSent)} / ${n(smsCap)}`, "texts used")] : []),
    ...(r.chatMessages != null ? [stat(n(r.chatMessages), "website chat messages answered")] : []),
  ];
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) rows.push(`<tr>${cells[i]}${cells[i + 1] ?? `<td style="width:50%"></td>`}</tr>`);
  const sources = r.leadsBySource.length
    ? `<p style="font-size:14px;line-height:1.6"><strong>Where leads came from:</strong> ${r.leadsBySource.map((s) => `${esc(s.label)} ${s.count}`).join(" · ")}</p>`
    : "";
  return {
    subject: `Your ${r.label} report: ${r.leads} new ${r.leads === 1 ? "lead" : "leads"}`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 8px">${esc(r.label)} at a glance</h1>
<p style="font-size:15px;line-height:1.6;margin:0 0 16px">Hi ${esc(site.owner)}, here's what came in last month and what your website did for you.</p>
<table style="border-collapse:collapse;width:100%;font-size:14px">${rows.join("")}</table>
${sources}
${r.sinceLaunch ? sinceLaunchBlock(r.sinceLaunch) : ""}
<p style="font-size:14px"><a href="${esc(adminUrl)}" style="color:${b.accent}">Open your dashboard</a> for every lead and customer.</p>`),
  };
}

/** Text to the owner about a new lead. Kept short: one SMS segment when the message is brief. */
export function newLeadOwnerText(lead: LeadLike & { id: string }, adminUrl: string) {
  // Plain ASCII only: one emoji or curly quote switches the whole text to a costlier encoding
  // (70 characters a segment instead of 160).
  // Spaces first: stripping first would glue "Line one\nLine two" into "Line oneLine two".
  const ascii = (t: string) => t.normalize("NFKD").replace(/\s+/g, " ").replace(/[^\x20-\x7E]/g, "").replace(/ {2,}/g, " ").trim();
  const who = [lead.name && ascii(lead.name), lead.phone ? formatPhone(lead.phone) : lead.email].filter(Boolean).join(", ") || "someone";
  const from = SOURCE_LABELS[lead.source] ?? lead.source;
  const msg = lead.message ? ascii(lead.message) : "";
  const said = msg ? ` "${msg.length > 60 ? `${msg.slice(0, 57)}...` : msg}"` : "";
  return `New lead (${from}): ${who}.${said} ${adminUrl}`;
}

/** Nudge to the business: a lead has been waiting with no one marking it contacted. */
export function staleLeadEmail(lead: LeadLike, waited: string, leadUrl: string) {
  const who = lead.name || (lead.phone ? formatPhone(lead.phone) : lead.email) || "A new lead";
  return {
    subject: `${who} is still waiting for a reply`,
    html: shell(`<h1 style="font-size:22px;margin:0 0 16px">${esc(who)} is still waiting</h1>
<p style="font-size:15px;line-height:1.6">This lead came in ${esc(waited)} and is still marked <strong>New</strong>. The first business to reply usually wins the job.</p>
<table style="border-collapse:collapse;font-size:14px">${[
      ["Phone", lead.phone ? formatPhone(lead.phone) : null],
      ["Email", lead.email],
      ["From", SOURCE_LABELS[lead.source] ?? lead.source],
    ]
      .filter(([, v]) => v)
      .map(([k, v]) => `<tr><td style="padding:4px 16px 4px 0;color:${b.muted}">${k}</td><td>${esc(v!)}</td></tr>`)
      .join("")}</table>
${lead.message ? `<p style="white-space:pre-wrap;background:#fff;border:1px solid ${b.border};border-radius:12px;padding:16px;font-size:14px">${esc(lead.message)}</p>` : ""}
<p style="font-size:14px">${lead.phone ? `<a href="tel:${esc(lead.phone)}" style="color:${b.accent}">Call them now</a> · ` : ""}<a href="${esc(leadUrl)}" style="color:${b.accent}">Open the lead</a>, then move it to Contacted so this reminder stops.</p>`),
  };
}
