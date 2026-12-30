import { NonRetriableError } from "inngest";

import { monthlyReportEmail, personalEmail, quoteEmail, taskDigestEmail } from "@/emails/templates";
import { inngest } from "@/inngest/client";
import type { Quote } from "@/lib/crm";
import { canTextContact, latestLeadId } from "@/lib/crm-server";
import { formatWhen } from "@/lib/hours";
import { sendEmail } from "@/lib/messaging/email";
import { sendSms } from "@/lib/messaging/sms";
import { buildMonthlyReport, previousMonth } from "@/lib/monthly-report";
import { hasStripe, stripe } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabase/admin";
import { site } from "@/site.config";
import { reportFailure } from "./shared";

/*
 * Background jobs behind the /admin CRM. Each slow call (Twilio, Resend, Stripe) runs inside
 * step.run(), so a retry never repeats a send, and Stripe calls carry idempotency keys too.
 */

function db() {
  const client = getSupabaseAdmin();
  if (!client) throw new NonRetriableError("Supabase is not configured");
  return client;
}

async function loadContact(id: string) {
  const { data } = await db().from("contacts").select("id, name, email, phone, stripe_customer_id").eq("id", id).maybeSingle();
  return data as { id: string; name: string | null; email: string | null; phone: string | null; stripe_customer_id: string | null } | null;
}

async function loadQuote(id: string) {
  const { data } = await db()
    .from("quotes")
    .select("id, number, created_at, contact_id, lead_id, items, tax_cents, total_cents, note, status, invoice_url, sent_at, invoiced_at, paid_at, stripe_invoice_id")
    .eq("id", id)
    .maybeSingle();
  return data as (Quote & { stripe_invoice_id: string | null }) | null;
}

// ── Inbox: a text or email staff wrote on a customer's page ──────────────────
export const sendInboxMessage = inngest.createFunction(
  { id: "crm-send-message", triggers: [{ event: "crm/message.send" }], onFailure: reportFailure("crm-send-message") },
  async ({ event, step }) => {
    const { contactId, channel, body, subject } = event.data as { contactId: string; channel: "sms" | "email"; body: string; subject?: string };
    if (!site.crm.inbox.enabled) return { skipped: "inbox off" };
    return step.run("send", async () => {
      const c = await loadContact(contactId);
      if (!c) return { skipped: "customer not found" };
      const leadId = await latestLeadId(db(), c.id);
      if (channel === "sms") {
        // Checked again here, next to the send, in case anything changed since the click.
        if (!(await canTextContact(db(), c.id, c.phone))) return { skipped: "no permission to text" };
        return sendSms({ to: c.phone!, body, kind: "inbox", leadId });
      }
      if (!c.email) return { skipped: "no email" };
      return sendEmail({
        to: c.email,
        subject: subject || `A message from ${site.shortName}`,
        html: personalEmail(body),
        kind: "inbox",
        leadId,
        replyTo: process.env.CONTACT_TO_EMAIL || undefined,
        logBody: body,
      });
    });
  },
);

// ── Quotes ───────────────────────────────────────────────────────────────────
export const sendQuote = inngest.createFunction(
  { id: "crm-send-quote", triggers: [{ event: "crm/quote.send" }], onFailure: reportFailure("crm-send-quote") },
  async ({ event, step }) => {
    const { quoteId } = event.data as { quoteId: string };
    const sent = await step.run("email-quote", async () => {
      const q = await loadQuote(quoteId);
      if (!q || q.status === "void" || q.status === "paid") return { skipped: "quote changed" };
      const c = await loadContact(q.contact_id);
      if (!c?.email) return { skipped: "no email" };
      return sendEmail({
        to: c.email,
        ...quoteEmail(q, c.name),
        kind: "quote",
        leadId: q.lead_id,
        replyTo: process.env.CONTACT_TO_EMAIL || undefined,
      });
    });
    if ("sent" in sent && sent.sent) {
      await step.run("mark-sent", () =>
        db().from("quotes").update({ status: "sent", sent_at: new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", quoteId).eq("status", "draft"),
      );
    }
    return sent;
  },
);

/**
 * Quote → Stripe invoice: find or create the customer in Stripe, add one invoice line per quote
 * line (plus tax), finalise it and have Stripe email it. Payment comes back through
 * /api/webhooks/stripe, which marks the quote paid.
 */
export const invoiceQuote = inngest.createFunction(
  { id: "crm-invoice-quote", triggers: [{ event: "crm/quote.invoice" }], onFailure: reportFailure("crm-invoice-quote") },
  async ({ event, step }) => {
    if (!site.crm.quotes.enabled) return { skipped: "quotes off" };
    if (!hasStripe()) throw new NonRetriableError("STRIPE_SECRET_KEY is not set");
    const { quoteId } = event.data as { quoteId: string };

    const q = await step.run("load", () => loadQuote(quoteId));
    if (!q || q.stripe_invoice_id || q.status === "void" || q.status === "paid") return { skipped: "already invoiced or closed" };
    const c = await step.run("load-customer", () => loadContact(q.contact_id));
    if (!c) return { skipped: "customer not found" };

    const customerId = await step.run("stripe-customer", async () => {
      if (c.stripe_customer_id) return c.stripe_customer_id;
      const created = await stripe<{ id: string }>(
        "POST",
        "customers",
        { name: c.name ?? undefined, email: c.email ?? undefined, phone: c.phone ?? undefined, "metadata[contact_id]": c.id },
        `contact-${c.id}`,
      );
      await db().from("contacts").update({ stripe_customer_id: created.id }).eq("id", c.id);
      return created.id;
    });

    const invoice = await step.run("stripe-invoice", async () => {
      const inv = await stripe<{ id: string }>(
        "POST",
        "invoices",
        {
          customer: customerId,
          collection_method: "send_invoice",
          days_until_due: site.crm.quotes.daysUntilDue,
          auto_advance: false,
          description: `Quote #${String(q.number).padStart(4, "0")}`,
          footer: q.note ?? undefined,
          "metadata[quote_id]": q.id,
        },
        `quote-invoice-${q.id}`,
      );
      const lines = [
        ...q.items.map((i) => ({ description: i.quantity === 1 ? i.description : `${i.description} × ${i.quantity}`, amount: Math.round(i.quantity * i.unit_cents) })),
        ...(q.tax_cents ? [{ description: "Sales tax", amount: q.tax_cents }] : []),
      ];
      for (const [n, line] of lines.entries()) {
        await stripe(
          "POST",
          "invoiceitems",
          { customer: customerId, invoice: inv.id, currency: "usd", amount: line.amount, description: line.description.slice(0, 250) },
          `quote-line-${q.id}-${n}`,
        );
      }
      const final = await stripe<{ id: string; hosted_invoice_url: string | null }>("POST", `invoices/${inv.id}/finalize`, {}, `quote-finalize-${q.id}`);
      // Stripe emails the invoice when the customer has an email; otherwise share the link by text.
      if (c.email) await stripe("POST", `invoices/${inv.id}/send`, {}, `quote-send-${q.id}`);
      return { id: final.id, url: final.hosted_invoice_url };
    });

    await step.run("save", () =>
      db()
        .from("quotes")
        .update({ status: "invoiced", stripe_invoice_id: invoice.id, invoice_url: invoice.url, invoiced_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", q.id),
    );
    return { invoiced: invoice.id };
  },
);

export const voidQuoteInvoice = inngest.createFunction(
  { id: "crm-void-invoice", triggers: [{ event: "crm/quote.void" }], onFailure: reportFailure("crm-void-invoice") },
  async ({ event, step }) => {
    if (!hasStripe()) return { skipped: "Stripe not set up" };
    const { quoteId } = event.data as { quoteId: string };
    return step.run("void", async () => {
      const q = await loadQuote(quoteId);
      if (!q?.stripe_invoice_id) return { skipped: "no invoice" };
      await stripe("POST", `invoices/${q.stripe_invoice_id}/void`, {}, `quote-void-${q.id}`);
      return { voided: q.stripe_invoice_id };
    });
  },
);

// ── Daily to-do email ────────────────────────────────────────────────────────
export const taskDigest = inngest.createFunction(
  {
    id: "crm-task-digest",
    triggers: [{ cron: `TZ=${site.timeZone} 0 ${site.crm.taskDigest.hour} * * *` }],
    onFailure: reportFailure("crm-task-digest"),
  },
  async ({ step }) => {
    const to = process.env.CONTACT_TO_EMAIL;
    if (!site.crm.taskDigest.enabled || !to) return { skipped: "digest off" };
    const endOfDay = new Date(Date.now() + 24 * 3600_000).toISOString();
    const tasks = await step.run("load-tasks", async () => {
      const { data } = await db()
        .from("tasks")
        .select("title, due_at, contacts(name, phone, email)")
        .is("done_at", null)
        .lte("due_at", endOfDay)
        .order("due_at")
        .limit(50);
      return (data ?? []) as unknown as { title: string; due_at: string; contacts: { name: string | null; phone: string | null; email: string | null } | null }[];
    });
    if (tasks.length === 0) return { skipped: "nothing due" };
    const now = Date.now();
    const email = taskDigestEmail(
      tasks.map((t) => ({
        title: t.title,
        due: formatWhen(t.due_at),
        who: t.contacts ? (t.contacts.name ?? t.contacts.phone ?? t.contacts.email) : null,
        overdue: new Date(t.due_at).getTime() < now,
      })),
      `${site.url}/admin`,
    );
    return step.run("send", () => sendEmail({ to, ...email, kind: "task_digest" }));
  },
);

// ── Monthly results email: the 1st of each month ─────────────────────────────
export const monthlyReport = inngest.createFunction(
  {
    id: "crm-monthly-report",
    triggers: [{ cron: `TZ=${site.timeZone} 0 ${site.crm.monthlyReport.hour} 1 * *` }],
    onFailure: reportFailure("crm-monthly-report"),
  },
  async ({ step }) => {
    const to = process.env.CONTACT_TO_EMAIL;
    if (!site.crm.monthlyReport.enabled || !to) return { skipped: "report off" };
    const report = await step.run("build-report", () => buildMonthlyReport(db(), previousMonth()));
    const email = monthlyReportEmail(report, site.smsMonthlyCap, `${site.url}/admin`);
    return step.run("send", () => sendEmail({ to, bcc: process.env.REPORT_COPY_TO || undefined, ...email, kind: "monthly_report" }));
  },
);

export const crmFunctions = [sendInboxMessage, sendQuote, invoiceQuote, voidQuoteInvoice, taskDigest, monthlyReport];
