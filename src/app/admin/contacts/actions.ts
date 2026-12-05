"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireStaff } from "@/lib/admin-auth";
import { toE164 } from "@/lib/phone";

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

  const { data: contact, error } = await supabase.from("contacts").insert(parsed.data).select("id").single();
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

  const { error } = await supabase
    .from("contacts")
    .update({ ...parsed.data, updated_at: new Date().toISOString() })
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
