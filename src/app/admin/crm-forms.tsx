"use client";

import { useActionState, useRef, useState } from "react";

import { importContacts, setJobAmount, type ImportState } from "@/app/admin/contacts/actions";
import { addTask, createQuote, quoteStep, sendMessage, type ActionState } from "@/app/admin/crm-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney, parseMoney, quoteTotals, type QuoteItem, type QuoteStatus } from "@/lib/crm";

function Feedback({ state, saved }: { state: ActionState; saved?: string }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-destructive">
        {state.error}
      </p>
    );
  if (state.ok && (state.message || saved))
    return (
      <p role="status" className="text-sm text-success">
        {state.message ?? saved}
      </p>
    );
  return null;
}

// ── Tasks ────────────────────────────────────────────────────────────────────

/** Add a follow-up or reminder. today/tomorrow are the business's local dates (from the server). */
export function TaskForm({ contactId, today, tomorrow }: { contactId?: string; today: string; tomorrow: string }) {
  const [state, action, pending] = useActionState(addTask, {});
  const id = contactId ? `task-${contactId}` : "task";
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="contactId" value={contactId ?? ""} />
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-title`}>{contactId ? "Remind me to…" : "Add a task"}</Label>
        <Input id={`${id}-title`} name="title" maxLength={200} placeholder="Call back about the quote" required />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-date`}>Due</Label>
          <Input id={`${id}-date`} name="date" type="date" defaultValue={tomorrow} min={today} required className="w-auto" />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-time`} className="sr-only">
            Time
          </Label>
          <Input id={`${id}-time`} name="time" type="time" defaultValue="09:00" className="w-auto" />
        </div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Add task"}
        </Button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

// ── Job amount ───────────────────────────────────────────────────────────────

export function JobAmountForm({ leadId, cents }: { leadId: string; cents: number | null }) {
  const [state, action, pending] = useActionState(setJobAmount, {});
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="leadId" value={leadId} />
      <Label htmlFor={`amount-${leadId}`} className="text-xs text-muted-foreground">
        Job value
      </Label>
      <Input
        id={`amount-${leadId}`}
        name="amount"
        inputMode="decimal"
        defaultValue={cents != null ? (cents / 100).toFixed(2) : ""}
        placeholder="$0.00"
        className="h-9 w-28"
      />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        Save
      </Button>
      {state.error && (
        <span role="alert" className="text-xs text-destructive">
          {state.error}
        </span>
      )}
      {state.ok && !pending && <span className="text-xs text-success">Saved</span>}
    </form>
  );
}

// ── Inbox ────────────────────────────────────────────────────────────────────

export function MessageComposer({
  contactId,
  canText,
  hasEmail,
  replies = [],
}: {
  contactId: string;
  canText: boolean;
  hasEmail: boolean;
  /** Saved replies (site.crm.savedReplies), already filled in for this customer. */
  replies?: { label: string; text: string }[];
}) {
  const [state, action, pending] = useActionState(sendMessage, {});
  const [channel, setChannel] = useState<"sms" | "email">(canText ? "sms" : "email");
  const [length, setLength] = useState(0);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  function applyReply(text: string) {
    const el = bodyRef.current;
    if (!el) return;
    el.value = text;
    setLength(text.length);
    el.focus();
    el.setSelectionRange(text.length, text.length);
  }
  if (!canText && !hasEmail) {
    return <p className="text-sm text-muted-foreground">Add an email address (or get permission to text) to message this customer.</p>;
  }
  return (
    <form action={action} className="space-y-2">
      <input type="hidden" name="contactId" value={contactId} />
      <fieldset className="flex gap-4 text-sm">
        <legend className="sr-only">Send as</legend>
        {(["sms", "email"] as const).map((ch) => {
          const allowed = ch === "sms" ? canText : hasEmail;
          return (
            <label key={ch} className={allowed ? "flex items-center gap-1.5" : "flex items-center gap-1.5 text-muted-foreground"}>
              <input
                type="radio"
                name="channel"
                value={ch}
                checked={channel === ch}
                disabled={!allowed}
                onChange={() => setChannel(ch)}
                className="accent-[var(--accent)]"
              />
              {ch === "sms" ? "Text" : "Email"}
              {!allowed && <span className="text-xs">{ch === "sms" ? "(no permission)" : "(no email)"}</span>}
            </label>
          );
        })}
      </fieldset>
      {channel === "email" && (
        <>
          <Label htmlFor="msg-subject" className="sr-only">
            Subject
          </Label>
          <Input id="msg-subject" name="subject" maxLength={150} placeholder="Subject (optional)" />
        </>
      )}
      {replies.length > 0 && (
        <div className="flex flex-wrap gap-1.5" aria-label="Saved replies">
          {replies.map((r) => (
            <button
              key={r.label}
              type="button"
              onClick={() => applyReply(r.text)}
              className="rounded-full border border-border px-3 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {r.label}
            </button>
          ))}
        </div>
      )}
      <Label htmlFor="msg-body" className="sr-only">
        Message
      </Label>
      <Textarea
        ref={bodyRef}
        id="msg-body"
        name="body"
        rows={3}
        maxLength={1600}
        required
        placeholder={channel === "sms" ? "Write a text…" : "Write an email…"}
        onChange={(e) => setLength(e.target.value.length)}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Sending…" : channel === "sms" ? "Send text" : "Send email"}
        </Button>
        {channel === "sms" && length > 160 && (
          <span className="font-mono text-xs text-muted-foreground">{Math.ceil(length / 153)} texts</span>
        )}
        <Feedback state={state} />
      </div>
    </form>
  );
}

// ── Quotes ───────────────────────────────────────────────────────────────────

type Line = { description: string; quantity: string; price: string };

export function QuoteBuilder({
  contactId,
  jobs,
  taxRatePercent,
}: {
  contactId: string;
  jobs: { id: string; label: string }[];
  taxRatePercent: number;
}) {
  const [state, action, pending] = useActionState(createQuote, {});
  const [lines, setLines] = useState<Line[]>([{ description: "", quantity: "1", price: "" }]);
  const items: QuoteItem[] = lines
    .filter((l) => l.description.trim())
    .map((l) => ({ description: l.description.trim(), quantity: Number(l.quantity) || 0, unit_cents: parseMoney(l.price) ?? 0 }));
  const totals = quoteTotals(items, taxRatePercent);
  const update = (i: number, patch: Partial<Line>) => setLines((ls) => ls.map((l, n) => (n === i ? { ...l, ...patch } : l)));

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="contactId" value={contactId} />
      <input type="hidden" name="items" value={JSON.stringify(items)} />
      <div className="space-y-1.5">
        <Label htmlFor="quote-job">For job</Label>
        <select
          id="quote-job"
          name="leadId"
          defaultValue={jobs[0]?.id ?? "new"}
          className="h-10 w-full rounded-lg border border-input bg-card px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {jobs.map((j) => (
            <option key={j.id} value={j.id}>
              {j.label}
            </option>
          ))}
          <option value="new">A new job</option>
        </select>
      </div>
      <div className="space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_4rem_6rem]">
            <Input aria-label={`Line ${i + 1} description`} className="col-span-2 sm:col-span-1" placeholder="Description" value={l.description} onChange={(e) => update(i, { description: e.target.value })} maxLength={200} />
            <Input aria-label={`Line ${i + 1} quantity`} inputMode="decimal" value={l.quantity} onChange={(e) => update(i, { quantity: e.target.value })} />
            <Input aria-label={`Line ${i + 1} price each`} inputMode="decimal" placeholder="$ each" value={l.price} onChange={(e) => update(i, { price: e.target.value })} />
          </div>
        ))}
        <button
          type="button"
          onClick={() => setLines((ls) => [...ls, { description: "", quantity: "1", price: "" }])}
          className="text-sm text-accent underline underline-offset-4"
        >
          Add a line
        </button>
      </div>
      <Label htmlFor="quote-note" className="sr-only">
        Note for the customer
      </Label>
      <Textarea id="quote-note" name="note" rows={2} maxLength={1000} placeholder="Note for the customer (optional)" />
      <p className="font-mono text-sm">
        {taxRatePercent > 0 && (
          <span className="text-muted-foreground">
            Subtotal {formatMoney(totals.subtotal)} · Tax {formatMoney(totals.tax)} ·{" "}
          </span>
        )}
        Total {formatMoney(totals.total)}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" disabled={pending || items.length === 0}>
          {pending ? "Saving…" : "Save quote"}
        </Button>
        <Feedback state={state} saved="Quote saved." />
      </div>
    </form>
  );
}

export function QuoteActions({ id, status, hasInvoice }: { id: string; status: QuoteStatus; hasInvoice: boolean }) {
  const [state, action, pending] = useActionState(quoteStep, {});
  const open = status !== "paid" && status !== "void";
  if (!open) return null;
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      {!hasInvoice && (
        <Button type="submit" name="action" value="send" size="sm" variant="outline" disabled={pending}>
          {status === "sent" ? "Email again" : "Email quote"}
        </Button>
      )}
      {!hasInvoice && (
        <Button type="submit" name="action" value="invoice" size="sm" disabled={pending}>
          Send Stripe invoice
        </Button>
      )}
      <Button type="submit" name="action" value="paid" size="sm" variant="outline" disabled={pending}>
        Mark paid
      </Button>
      <Button type="submit" name="action" value="void" size="sm" variant="ghost" disabled={pending}>
        Cancel
      </Button>
      <Feedback state={state} />
    </form>
  );
}

// ── CSV import ───────────────────────────────────────────────────────────────

export function ImportForm() {
  const [state, action, pending] = useActionState<ImportState, FormData>(importContacts, {});
  return (
    <form action={action} className="space-y-3 rounded-2xl border border-border bg-card p-5 shadow-[var(--shadow-soft)]">
      <div className="space-y-1.5">
        <Label htmlFor="import-file">CSV file</Label>
        <Input id="import-file" name="file" type="file" accept=".csv,text/csv" required className="h-auto py-2" />
      </div>
      <Button type="submit" disabled={pending}>
        {pending ? "Importing…" : "Import customers"}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-destructive">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p role="status" className="text-sm text-success">
          Added {state.added} new {state.added === 1 ? "customer" : "customers"}, updated {state.updated}.
        </p>
      )}
      {state.skipped && state.skipped.length > 0 && (
        <div className="text-sm">
          <p className="text-muted-foreground">Skipped rows:</p>
          <ul className="mt-1 list-disc pl-5 text-muted-foreground">
            {state.skipped.map((s) => (
              <li key={s.row}>
                Row {s.row}: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}
    </form>
  );
}
