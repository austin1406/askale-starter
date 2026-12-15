"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { sendEvent } from "@/inngest/client";
import { requireStaff } from "@/lib/admin-auth";
import { quoteTotals } from "@/lib/crm";
import { canTextContact } from "@/lib/crm-server";
import { hasResend, hasInngest } from "@/lib/env";
import { zonedTime } from "@/lib/hours";
import { checkAdminSendRateLimit } from "@/lib/rate-limit";
import { hasStripe } from "@/lib/stripe";
import { site } from "@/site.config";

/*
 * Tasks, inbox and quote actions for /admin. Each one checks the staff session, validates its
 * input with Zod, and writes as the signed-in user so RLS applies. Anything slow (Twilio, Resend,
 * Stripe) is handed to a background job.
 */

export type ActionState = { error?: string; ok?: boolean; message?: string };

const uuid = z.string().uuid();
const text = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const first = (e: z.ZodError) => e.issues[0]?.message ?? "Check the form.";

function refresh(contactId?: string | null) {
  revalidatePath("/admin", "layout");
  if (contactId) revalidatePath(`/admin/contacts/${contactId}`);
}

// ── Tasks ────────────────────────────────────────────────────────────────────

const taskSchema = z.object({
  contactId: z.union([uuid, z.literal("")]).transform((v) => v || null),
  title: z.string().trim().min(1, "What needs doing?").max(200, "Keep it under 200 characters."),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  time: z
    .string()
    .regex(/^(\d{2}:\d{2})?$/, "Pick a time.")
    .transform((v) => v || "09:00"),
});

export async function addTask(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireStaff();
  const parsed = taskSchema.safeParse({ contactId: text(fd, "contactId"), title: text(fd, "title"), date: text(fd, "date"), time: text(fd, "time") });
  if (!parsed.success) return { error: first(parsed.error) };
  const due = zonedTime(parsed.data.date, parsed.data.time);
  if (Number.isNaN(due.getTime())) return { error: "Pick a valid date." };
  const { error } = await supabase.from("tasks").insert({ contact_id: parsed.data.contactId, title: parsed.data.title, due_at: due.toISOString() });
  if (error) {
    console.error("[admin] add task failed", error.message);
    return { error: "Couldn't save the task. Try again." };
  }
  refresh(parsed.data.contactId);
  return { ok: true };
}

export async function setTaskDone(fd: FormData) {
  const { supabase } = await requireStaff();
  const parsed = z.object({ id: uuid, done: z.enum(["true", "false"]) }).safeParse({ id: fd.get("id"), done: fd.get("done") });
  if (!parsed.success) return;
  const { data } = await supabase
    .from("tasks")
    .update({ done_at: parsed.data.done === "true" ? new Date().toISOString() : null })
    .eq("id", parsed.data.id)
    .select("contact_id")
    .maybeSingle();
  refresh(data?.contact_id as string | null);
}

export async function deleteTask(fd: FormData) {
  const { supabase } = await requireStaff();
  const id = uuid.safeParse(fd.get("id"));
  if (!id.success) return;
  const { data } = await supabase.from("tasks").delete().eq("id", id.data).select("contact_id").maybeSingle();
  refresh(data?.contact_id as string | null);
}

// ── Inbox (automation plans: site.crm.inbox) ─────────────────────────────────

const messageSchema = z.object({
  contactId: uuid,
  channel: z.enum(["sms", "email"]),
  body: z.string().trim().min(1, "Write a message first.").max(1600, "Keep it under 1,600 characters."),
  subject: z.string().trim().max(150).optional(),
});

export async function sendMessage(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase, email } = await requireStaff();
  if (!site.crm.inbox.enabled) return { error: "The inbox isn't part of this plan." };
  const parsed = messageSchema.safeParse({
    contactId: fd.get("contactId"),
    channel: fd.get("channel"),
    body: text(fd, "body"),
    subject: text(fd, "subject") || undefined,
  });
  if (!parsed.success) return { error: first(parsed.error) };
  const { contactId, channel } = parsed.data;

  const { data: c } = await supabase.from("contacts").select("id, email, phone").eq("id", contactId).maybeSingle();
  if (!c) return { error: "Unknown customer." };
  if (channel === "sms" && !(await canTextContact(supabase, c.id, c.phone))) {
    return { error: "You can't text this customer: they haven't texted, called, or agreed to texts. Send an email instead." };
  }
  if (channel === "email" && !c.email) return { error: "This customer has no email address." };
  if (channel === "email" && !hasResend()) return { error: "Email isn't set up on this site yet." };
  if (!hasInngest()) return { error: "Background jobs aren't set up on this site yet, so nothing can be sent." };

  const rl = await checkAdminSendRateLimit(email || "staff");
  if (!rl.ok) return { error: "That's a lot of messages in a short time. Wait a few minutes and try again." };

  await sendEvent({ name: "crm/message.send", data: parsed.data });
  return { ok: true, message: "Sending. It shows in the history in a few seconds (refresh)." };
}

// ── Quotes (paid upgrade: site.crm.quotes) ───────────────────────────────────

const itemSchema = z.object({
  description: z.string().trim().min(1, "Every line needs a description.").max(200),
  quantity: z.number().positive("Quantity must be more than 0.").max(10000),
  unit_cents: z.number().int().min(0).max(100000000),
});
const quoteSchema = z.object({
  contactId: uuid,
  leadId: z.union([uuid, z.literal("new")]),
  items: z.array(itemSchema).min(1, "Add at least one line.").max(50),
  note: z
    .string()
    .trim()
    .max(1000)
    .transform((v) => v || null),
});

export async function createQuote(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireStaff();
  if (!site.crm.quotes.enabled) return { error: "Quotes aren't switched on for this site." };
  let items: unknown;
  try {
    items = JSON.parse(text(fd, "items"));
  } catch {
    return { error: "Check the quote lines." };
  }
  const parsed = quoteSchema.safeParse({ contactId: fd.get("contactId"), leadId: fd.get("leadId"), items, note: text(fd, "note") });
  if (!parsed.success) return { error: first(parsed.error) };
  const { contactId, note } = parsed.data;

  const { data: c } = await supabase.from("contacts").select("id, name, email, phone").eq("id", contactId).maybeSingle();
  if (!c) return { error: "Unknown customer." };

  let leadId = parsed.data.leadId;
  if (leadId === "new") {
    const { data, error } = await supabase
      .from("leads")
      .insert({ name: c.name, email: c.email, phone: c.phone, contact_id: c.id, source: "manual", stage: "quoted", message: parsed.data.items[0].description })
      .select("id")
      .single();
    if (error || !data) return { error: "Couldn't create the job for this quote." };
    leadId = data.id as string;
  } else {
    const { data: lead } = await supabase.from("leads").select("id").eq("id", leadId).eq("contact_id", c.id).maybeSingle();
    if (!lead) return { error: "Pick one of this customer's jobs." };
    // A quote moves an early-stage job to Quoted on the pipeline.
    await supabase.from("leads").update({ stage: "quoted" }).eq("id", leadId).in("stage", ["new", "contacted"]);
  }

  const totals = quoteTotals(parsed.data.items, site.crm.quotes.taxRatePercent);
  const { error } = await supabase
    .from("quotes")
    .insert({ contact_id: c.id, lead_id: leadId, items: parsed.data.items, tax_cents: totals.tax, total_cents: totals.total, note });
  if (error) {
    console.error("[admin] create quote failed", error.message);
    return { error: "Couldn't save the quote. Try again." };
  }
  refresh(c.id);
  return { ok: true };
}

const quoteAction = z.object({
  id: uuid,
  action: z.enum(["send", "invoice", "paid", "void"]),
});

/** One form for the buttons on a quote: email it, invoice it in Stripe, mark paid (cash/check), cancel. */
export async function quoteStep(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { supabase } = await requireStaff();
  if (!site.crm.quotes.enabled) return { error: "Quotes aren't switched on for this site." };
  const parsed = quoteAction.safeParse({ id: fd.get("id"), action: fd.get("action") });
  if (!parsed.success) return { error: "Unknown action." };
  const { id, action } = parsed.data;

  const { data: q } = await supabase.from("quotes").select("id, contact_id, lead_id, status, total_cents, stripe_invoice_id, contacts(email)").eq("id", id).maybeSingle();
  if (!q) return { error: "Unknown quote." };
  const email = (q.contacts as unknown as { email: string | null } | null)?.email;
  const now = new Date().toISOString();

  if (action === "send") {
    if (!email) return { error: "This customer has no email address. Add one, or text them the total." };
    if (!hasResend() || !hasInngest()) return { error: "Email or background jobs aren't set up on this site yet." };
    await sendEvent({ name: "crm/quote.send", data: { quoteId: id } });
    return { ok: true, message: "Emailing the quote." };
  }
  if (action === "invoice") {
    if (q.stripe_invoice_id) return { error: "This quote already has an invoice." };
    if (q.status === "paid" || q.status === "void") return { error: "This quote is closed." };
    if (!hasStripe() || !hasInngest()) return { error: "Stripe isn't connected on this site yet (see the setup guide)." };
    await sendEvent({ name: "crm/quote.invoice", data: { quoteId: id } });
    return { ok: true, message: email ? "Creating the Stripe invoice and emailing it." : "Creating the Stripe invoice. They have no email, so share the link when it appears." };
  }
  if (action === "paid") {
    const { error } = await supabase.from("quotes").update({ status: "paid", paid_at: now, updated_at: now }).eq("id", id);
    if (error) return { error: "Couldn't save. Try again." };
    await supabase.from("leads").update({ amount_cents: q.total_cents }).eq("id", q.lead_id);
    refresh(q.contact_id);
    return { ok: true };
  }
  // void
  if (q.status === "paid") return { error: "This quote is already paid." };
  const { error } = await supabase.from("quotes").update({ status: "void", updated_at: now }).eq("id", id);
  if (error) return { error: "Couldn't save. Try again." };
  if (q.stripe_invoice_id && hasInngest()) await sendEvent({ name: "crm/quote.void", data: { quoteId: id } });
  refresh(q.contact_id);
  return { ok: true };
}
