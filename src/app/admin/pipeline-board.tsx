"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition, type DragEvent } from "react";

import { moveLead } from "@/app/admin/actions";
import { StageSelect } from "@/app/admin/stage-select";
import { LEAD_STAGES, SOURCE_LABELS, STAGE_LABELS, displayName, type Lead, type LeadStage } from "@/lib/leads";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

export type BoardLead = Pick<Lead, "id" | "name" | "email" | "phone" | "message" | "source" | "stage" | "contact_id"> & {
  /** Already formatted in the business's time zone on the server. */
  when: string;
  created_at: string;
};

const HINTS: Partial<Record<LeadStage, string>> = {
  completed: "Starts the review request and follow-ups that are on",
};

/**
 * The pipeline: one column per stage. Drag a card to another column (mouse or trackpad), or use
 * its "Move to" menu (phones, keyboard). The card moves straight away; if saving fails it goes
 * back and an error shows.
 */
export function PipelineBoard({ leads, closedLimit }: { leads: BoardLead[]; closedLimit: number }) {
  const [shown, moveShown] = useOptimistic(leads, (state, move: { id: string; stage: LeadStage }) =>
    state.map((l) => (l.id === move.id ? { ...l, stage: move.stage } : l)),
  );
  const [, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<LeadStage | null>(null);

  function move(id: string, stage: LeadStage) {
    const lead = shown.find((l) => l.id === id);
    if (!lead || lead.stage === stage) return;
    setError(null);
    startTransition(async () => {
      moveShown({ id, stage });
      const r = await moveLead(id, stage);
      if (!r.ok) setError(r.error);
    });
  }

  function onDrop(e: DragEvent, stage: LeadStage) {
    e.preventDefault();
    const id = e.dataTransfer.getData("text/plain") || dragging;
    setOver(null);
    setDragging(null);
    if (id) move(id, stage);
  }

  return (
    <div>
      {error && (
        <p role="alert" className="mb-4 rounded-lg bg-muted px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:px-0">
        {LEAD_STAGES.map((stage) => {
          const cards = shown.filter((l) => l.stage === stage);
          const closed = stage === "completed" || stage === "lost";
          return (
            <section
              key={stage}
              aria-labelledby={`col-${stage}`}
              onDragOver={(e) => {
                if (!dragging) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over !== stage) setOver(stage);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === stage ? null : o));
              }}
              onDrop={(e) => onDrop(e, stage)}
              className={cn(
                "flex w-[16rem] shrink-0 snap-start flex-col lg:w-auto lg:min-w-[11.5rem] lg:flex-1 rounded-2xl border border-border bg-muted/40 p-3 transition-colors duration-150",
                over === stage && "border-accent bg-accent/10",
              )}
            >
              <header className="flex items-baseline justify-between gap-2 px-1">
                <h3 id={`col-${stage}`} className="font-medium">
                  {STAGE_LABELS[stage]}
                </h3>
                <span className="font-mono text-xs text-muted-foreground">{cards.length}</span>
              </header>
              {HINTS[stage] && <p className="mt-1 px-1 text-xs text-muted-foreground">{HINTS[stage]}</p>}
              {closed && cards.length >= closedLimit && (
                <p className="mt-1 px-1 text-xs text-muted-foreground">Latest {closedLimit} shown</p>
              )}

              <ul className="mt-3 flex min-h-24 flex-1 flex-col gap-2">
                {cards.map((lead) => (
                  <li
                    key={lead.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/plain", lead.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDragging(lead.id);
                    }}
                    onDragEnd={() => {
                      setDragging(null);
                      setOver(null);
                    }}
                    className={cn(
                      "relative cursor-grab rounded-xl border border-border bg-card p-3 text-sm shadow-[var(--shadow-soft)] transition-[opacity,transform] duration-150 active:cursor-grabbing motion-safe:hover:-translate-y-px",
                      dragging === lead.id && "opacity-40",
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        {lead.contact_id ? (
                          <Link
                            href={`/admin/contacts/${lead.contact_id}`}
                            className="block truncate font-medium underline-offset-4 hover:underline"
                            draggable={false}
                          >
                            {displayName(lead)}
                          </Link>
                        ) : (
                          <p className="truncate font-medium">{displayName(lead)}</p>
                        )}
                        {(lead.phone || lead.email) && (
                          <a
                            className="mt-0.5 block truncate text-accent underline underline-offset-4"
                            href={lead.phone ? `tel:${lead.phone}` : `mailto:${lead.email}`}
                            draggable={false}
                          >
                            {lead.phone ? formatPhone(lead.phone) : lead.email}
                          </a>
                        )}
                        <p className="mt-1 font-mono text-[0.7rem] text-muted-foreground">
                          {SOURCE_LABELS[lead.source] ?? lead.source} · <time dateTime={lead.created_at}>{lead.when}</time>
                        </p>
                      </div>
                    </div>
                    {lead.message && <p className="mt-2 line-clamp-3 whitespace-pre-line text-muted-foreground">{lead.message}</p>}
                    <div className="mt-3 flex justify-end">
                      <StageSelect id={lead.id} stage={lead.stage} onMove={(s) => move(lead.id, s)} />
                    </div>
                  </li>
                ))}
                {cards.length === 0 && (
                  <li className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
                    {dragging ? "Drop here" : "Nothing here"}
                  </li>
                )}
              </ul>
            </section>
          );
        })}
      </div>
    </div>
  );
}
