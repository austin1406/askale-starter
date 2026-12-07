"use client";

import Link from "next/link";
import { useActionState } from "react";

import { addNote, createCustomer, startJob, updateContact, type FormState } from "@/app/admin/contacts/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { Contact } from "@/lib/leads";
import { formatPhone } from "@/lib/phone";

function Status({ state, saved }: { state: FormState; saved?: string }) {
  if (state.error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}{" "}
        {state.existingId && (
          <Link className="underline underline-offset-4" href={`/admin/contacts/${state.existingId}`}>
            Open that customer
          </Link>
        )}
      </p>
    );
  }
  if (state.ok && saved) {
    return (
      <p role="status" className="text-sm text-success">
        {saved}
      </p>
    );
  }
  return null;
}

function DetailFields({ c }: { c?: Pick<Contact, "name" | "email" | "phone"> & { tags?: string[] } }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      <div className="space-y-1.5">
        <Label htmlFor="c-name">Name</Label>
        <Input id="c-name" name="name" defaultValue={c?.name ?? ""} autoComplete="off" maxLength={100} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-phone">Phone</Label>
        <Input id="c-phone" name="phone" type="tel" defaultValue={c?.phone ? formatPhone(c.phone) : ""} autoComplete="off" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="c-email">Email</Label>
        <Input id="c-email" name="email" type="email" defaultValue={c?.email ?? ""} autoComplete="off" maxLength={254} />
      </div>
      <div className="space-y-1.5 sm:col-span-3">
        <Label htmlFor="c-tags">Tags</Label>
        <Input id="c-tags" name="tags" defaultValue={c?.tags?.join(", ") ?? ""} autoComplete="off" placeholder="vip, repeat, irving (comma between tags)" />
      </div>
    </div>
  );
}

/** For walk-ins and phone calls: the customer, and what they need as a New job. */
export function AddCustomerForm() {
  const [state, action, pending] = useActionState(createCustomer, {});
  return (
    <form action={action} noValidate className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
      <DetailFields />
      <div className="space-y-1.5">
        <Label htmlFor="c-message">What do they need?</Label>
        <Textarea id="c-message" name="message" rows={2} maxLength={2000} />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="addJob" defaultChecked className="size-4 accent-[var(--accent)]" />
        Add it to the pipeline as a New job
      </label>
      <p className="text-xs text-muted-foreground">
        Customers added by hand don&apos;t get the automatic welcome text or follow-up, since they didn&apos;t ask through the site.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : "Add customer"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function EditContactForm({ contact }: { contact: Contact & { tags: string[] } }) {
  const [state, action, pending] = useActionState(updateContact, {});
  return (
    <form action={action} noValidate className="space-y-4">
      <input type="hidden" name="id" value={contact.id} />
      <DetailFields c={contact} />
      <p className="text-xs text-muted-foreground">Changes also apply to this customer&apos;s jobs, so texts and emails go to the new details.</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save details"}
        </Button>
        <Status state={state} saved="Saved." />
      </div>
    </form>
  );
}

export function NoteForm({ contactId }: { contactId: string }) {
  const [state, action, pending] = useActionState(addNote, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="contactId" value={contactId} />
      <Label htmlFor="note-body" className="sr-only">
        Add a note
      </Label>
      <Textarea id="note-body" name="body" rows={3} maxLength={2000} placeholder="Add a note: gate code, preferences, what you quoted…" required />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Add note"}
        </Button>
        <Status state={state} />
      </div>
    </form>
  );
}

export function NewJobForm({ contactId }: { contactId: string }) {
  const [state, action, pending] = useActionState(startJob, {});
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="contactId" value={contactId} />
      <Label htmlFor="job-message">New job for this customer</Label>
      <Textarea id="job-message" name="message" rows={2} maxLength={2000} placeholder="What do they need?" />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="outline" disabled={pending}>
          {pending ? "Adding…" : "Add to pipeline"}
        </Button>
        <Status state={state} saved="Added to New on the pipeline." />
      </div>
    </form>
  );
}
