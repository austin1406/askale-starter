"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireStaff } from "@/lib/admin-auth";
import { parseCsv, parseMoney, parseTags } from "@/lib/crm";
import { toE164 } from "@/lib/phone";
import { site } from "@/site.config";

/*
 * Customer (contact) actions for /admin. Every one checks the staff session first, validates
 * its input with Zod, and writes as the signed-in user, so the RLS policies in
 * supabase/migrations/20261205000000_contacts_and_pipeline.sql apply.
 */

export type FormState = { error?: string; ok?: boolean; existingId?: string };

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Keep it under ${max} characters.`)
    .transform((v) => v || null);

const details = z
  .object({
    name: optionalText(100),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .max(254)
      .refine((v) => v === "" || z.email().safeParse(v).success, "Check the email address.")
      .transform((v) => v || null),
    phone: z
      .string()
      .trim()
      .max(30)
      .refine((v) => v === "" || toE164(v) !== null, "Check the phone number (10 digits).")
      .transform((v) => (v ? toE164(v) : null)),
  })
  .refine((d) => d.email || d.phone, { message: "Add a phone number or an email." });

const uuid = z.string().uuid();

function field(fd: FormData, name: string) {
  return String(fd.get(name) ?? "");
}

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Check the form.";
}

/** Unique phone/email: say who already has it instead of failing silently. */
async function duplicateOf(supabase: Awaited<ReturnType<typeof requireStaff>>["supabase"], d: { email: string | null; phone: string | null }, exceptId?: string) {
  const checks = [
    d.phone ? supabase.from("contacts").select("id").eq("phone", d.phone) : null,
    d.email ? supabase.from("contacts").select("id").ilike("email", d.email.replace(/[%_\\]/g, "\\$&")) : null,
  ];
  for (const q of checks) {
    if (!q) continue;
    const { data } = await (exceptId ? q.neq("id", exceptId) : q).limit(1).maybeSingle();
    if (data) return data.id as string;
  }
  return null;
}

/** "Add a customer": creates the contact, and (ticked by default) a New job on the pipeline. */
export async function createCustomer(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await requireStaff();
  const parsed = details.safeParse({ name: field(fd, "name"), email: field(fd, "email"), phone: field(fd, "phone") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const need = optionalText(2000).safeParse(field(fd, "message"));
  if (!need.success) return { error: firstIssue(need.error) };
  const addJob = fd.get("addJob") === "on";

  const existingId = await duplicateOf(supabase, parsed.data);
  if (existingId) return { error: "That phone or email already belongs to a customer.", existingId };

  const tags = parseTags(field(fd, "tags"));
  const { data: contact, error } = await supabase.from("contacts").insert({ ...parsed.data, tags }).select("id").single();
  if (error || !contact) {
    console.error("[admin] add customer failed", error?.message);
    return { error: "Couldn't save the customer. Try again." };
  }

  if (addJob) {
    // Added by hand: no "new lead" email or automatic texts (the customer didn't opt in on the site).
    const { error: jobError } = await supabase
      .from("leads")
      .insert({ ...parsed.data, contact_id: contact.id, source: "manual", stage: "new", message: need.data });
    if (jobError) console.error("[admin] add job failed", jobError.message);
  } else if (need.data) {
    await supabase.from("contact_notes").insert({ contact_id: contact.id, body: need.data });
  }

  revalidatePath("/admin", "layout");
  redirect(`/admin/contacts/${contact.id}`);
}

/** Edit name / phone / email. The database copies the change onto the customer's jobs. */
export async function updateContact(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await requireStaff();
  const id = uuid.safeParse(fd.get("id"));
  if (!id.success) return { error: "Unknown customer." };
  const parsed = details.safeParse({ name: field(fd, "name"), email: field(fd, "email"), phone: field(fd, "phone") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };

  const existingId = await duplicateOf(supabase, parsed.data, id.data);
  if (existingId) return { error: "That phone or email already belongs to another customer.", existingId };

  const tags = parseTags(field(fd, "tags"));
  const { error } = await supabase
    .from("contacts")
    .update({ ...parsed.data, tags, updated_at: new Date().toISOString() })
    .eq("id", id.data);
  if (error) {
    console.error("[admin] update customer failed", error.message);
    return { error: "Couldn't save. Try again." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

const noteSchema = z.object({
  contactId: uuid,
  body: z.string().trim().min(1, "Write something first.").max(2000, "Keep notes under 2,000 characters."),
});

export async function addNote(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await requireStaff();
  const parsed = noteSchema.safeParse({ contactId: fd.get("contactId"), body: field(fd, "body") });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  // author_email is filled in by the database from the signed-in user.
  const { error } = await supabase.from("contact_notes").insert({ contact_id: parsed.data.contactId, body: parsed.data.body });
  if (error) {
    console.error("[admin] add note failed", error.message);
    return { error: "Couldn't save the note. Try again." };
  }
  revalidatePath(`/admin/contacts/${parsed.data.contactId}`);
  return { ok: true };
}

export async function deleteNote(fd: FormData) {
  const { supabase } = await requireStaff();
  const parsed = z.object({ id: uuid, contactId: uuid }).safeParse({ id: fd.get("id"), contactId: fd.get("contactId") });
  if (!parsed.success) return;
  const { error } = await supabase.from("contact_notes").delete().eq("id", parsed.data.id);
  if (error) console.error("[admin] delete note failed", error.message);
  revalidatePath(`/admin/contacts/${parsed.data.contactId}`);
}

/** "New job" for an existing customer: a fresh card in New on the pipeline. */
export async function startJob(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await requireStaff();
  const id = uuid.safeParse(fd.get("contactId"));
  if (!id.success) return { error: "Unknown customer." };
  const need = optionalText(2000).safeParse(field(fd, "message"));
  if (!need.success) return { error: firstIssue(need.error) };

  const { data: c } = await supabase.from("contacts").select("name, email, phone").eq("id", id.data).maybeSingle();
  if (!c) return { error: "Unknown customer." };
  const { error } = await supabase
    .from("leads")
    .insert({ name: c.name, email: c.email, phone: c.phone, contact_id: id.data, source: "manual", stage: "new", message: need.data });
  if (error) {
    console.error("[admin] new job failed", error.message);
    return { error: "Couldn't add the job. Try again." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

/** What a job was worth. Done jobs add up to the customer's lifetime value. */
export async function setJobAmount(_prev: FormState, fd: FormData): Promise<FormState> {
  const { supabase } = await requireStaff();
  const id = uuid.safeParse(fd.get("leadId"));
  if (!id.success) return { error: "Unknown job." };
  const raw = field(fd, "amount").trim();
  const cents = raw === "" ? null : parseMoney(raw);
  if (raw !== "" && cents === null) return { error: "Enter an amount like 250 or 249.99." };
  const { error } = await supabase.from("leads").update({ amount_cents: cents }).eq("id", id.data);
  if (error) {
    console.error("[admin] job amount failed", error.message);
    return { error: "Couldn't save. Try again." };
  }
  revalidatePath("/admin", "layout");
  return { ok: true };
}

// ── CSV import (paid upgrade: site.crm.import) ───────────────────────────────

export type ImportState = FormState & { added?: number; updated?: number; skipped?: { row: number; reason: string }[] };

const MAX_IMPORT_ROWS = 1000;
const MAX_IMPORT_BYTES = 1_000_000;

/**
 * Imports customers from a CSV with a header row. Recognised columns (any order, any case):
 * name, phone, email, tags, notes. Existing customers (same phone or email) get the new tags and a
 * missing name; nobody is ever deleted or overwritten. A handful of queries in total, so even
 * 1,000 rows finish quickly inside the request.
 */
export async function importContacts(_prev: ImportState, fd: FormData): Promise<ImportState> {
  const { supabase } = await requireStaff();
  if (!site.crm.import.enabled) return { error: "Import isn't switched on for this site." };
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a .csv file first." };
  if (file.size > MAX_IMPORT_BYTES) return { error: "That file is over 1 MB. Split it into smaller files." };

  const rows = parseCsv(await file.text());
  const header = (rows.shift() ?? []).map((h) => h.trim().toLowerCase());
  const col = (...names: string[]) => header.findIndex((h) => names.includes(h));
  const at = {
    name: col("name", "full name", "customer", "customer name"),
    phone: col("phone", "phone number", "mobile", "cell"),
    email: col("email", "email address", "e-mail"),
    tags: col("tags", "tag", "labels"),
    notes: col("notes", "note"),
  };
  if (at.phone < 0 && at.email < 0) return { error: "The first row needs a 'phone' or 'email' column." };
  if (rows.length > MAX_IMPORT_ROWS) return { error: `Up to ${MAX_IMPORT_ROWS} customers per file. This one has ${rows.length}.` };

  type Row = { name: string | null; email: string | null; phone: string | null; tags: string[]; notes: string | null };
  const skipped: { row: number; reason: string }[] = [];
  const byKey = new Map<string, Row>();
  rows.forEach((r, i) => {
    const get = (k: number) => (k >= 0 ? (r[k] ?? "").trim() : "");
    const parsed = details.safeParse({ name: get(at.name).slice(0, 100), email: get(at.email), phone: get(at.phone) });
    if (!parsed.success) return skipped.push({ row: i + 2, reason: firstIssue(parsed.error) });
    const key = parsed.data.phone ?? parsed.data.email!;
    const prev = byKey.get(key);
    const row: Row = { ...parsed.data, tags: parseTags(get(at.tags)), notes: get(at.notes).slice(0, 2000) || null };
    byKey.set(key, prev ? { ...prev, tags: [...new Set([...prev.tags, ...row.tags])].slice(0, 20) } : row);
  });
  const incoming = [...byKey.values()];
  if (incoming.length === 0) return { error: "No customers found in that file.", skipped: skipped.slice(0, 20) };

  // Who do we already have?
  const phones = incoming.map((r) => r.phone).filter((p): p is string => Boolean(p));
  const emails = incoming.map((r) => r.email).filter((e): e is string => Boolean(e));
  const [byPhone, byEmail] = await Promise.all([
    phones.length ? supabase.from("contacts").select("id, name, email, phone, tags").in("phone", phones) : { data: [] },
    emails.length ? supabase.from("contacts").select("id, name, email, phone, tags").in("email", emails) : { data: [] },
  ]);
  type Existing = { id: string; name: string | null; email: string | null; phone: string | null; tags: string[] };
  const existing = [...((byPhone.data ?? []) as Existing[]), ...((byEmail.data ?? []) as Existing[])];
  const findExisting = (r: Row) => existing.find((c) => (r.phone && c.phone === r.phone) || (r.email && c.email?.toLowerCase() === r.email));

  const toInsert = incoming.filter((r) => !findExisting(r));
  const toUpdate = incoming
    .map((r) => ({ r, c: findExisting(r) }))
    .filter((x): x is { r: Row; c: Existing } => Boolean(x.c))
    .map(({ r, c }) => ({
      id: c.id,
      name: c.name ?? r.name,
      email: c.email,
      phone: c.phone,
      tags: [...new Set([...c.tags, ...r.tags])].slice(0, 20),
    }));

  if (toInsert.length) {
    const { data, error } = await supabase
      .from("contacts")
      .insert(toInsert.map(({ name, email, phone, tags }) => ({ name, email, phone, tags })))
      .select("id, phone, email");
    if (error) {
      console.error("[admin] import insert failed", error.message);
      return { error: "Couldn't import. A phone or email may appear twice in the file under different rows. Nothing was added." };
    }
    const notes = toInsert
      .map((r) => ({ r, c: data.find((c) => (r.phone && c.phone === r.phone) || (r.email && c.email === r.email)) }))
      .filter((x) => x.r.notes && x.c)
      .map((x) => ({ contact_id: x.c!.id as string, body: x.r.notes! }));
    if (notes.length) await supabase.from("contact_notes").insert(notes);
  }
  // Customers we already had: add a missing name and merge tags, in one upsert (never overwrite).
  let updated = 0;
  if (toUpdate.length) {
    const { error } = await supabase.from("contacts").upsert(toUpdate, { onConflict: "id" });
    if (error) console.error("[admin] import update failed", error.message);
    else updated = toUpdate.length;
  }

  revalidatePath("/admin", "layout");
  return { ok: true, added: toInsert.length, updated, skipped: skipped.slice(0, 20) };
}
