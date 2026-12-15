"use client";

import { useOptimistic, useState, useTransition } from "react";

import { moveLead } from "@/app/admin/actions";
import { LEAD_STAGES, STAGE_LABELS, type LeadStage } from "@/lib/leads";
import { cn } from "@/lib/utils";

/**
 * "Move to" menu for one job. Changing it saves right away. It's also how the pipeline works
 * on phones and with a keyboard, where dragging cards isn't practical.
 * Pass onMove to let a parent (the board) update optimistically and do the saving.
 */
export function StageSelect({
  id,
  stage,
  onMove,
  className,
}: {
  id: string;
  stage: LeadStage;
  onMove?: (stage: LeadStage) => void;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [shown, setShown] = useOptimistic(stage);

  function change(next: LeadStage) {
    if (onMove) return onMove(next);
    setError(null);
    startTransition(async () => {
      setShown(next);
      const r = await moveLead(id, next);
      if (!r.ok) setError(r.error);
    });
  }

  return (
    <span className={cn("relative inline-flex flex-col items-end gap-1", className)}>
      <label className="sr-only" htmlFor={`stage-${id}`}>
        Move to
      </label>
      <select
        id={`stage-${id}`}
        value={shown}
        disabled={pending}
        onChange={(e) => change(e.target.value as LeadStage)}
        className="h-9 rounded-lg border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
      >
        {LEAD_STAGES.map((s) => (
          <option key={s} value={s}>
            {STAGE_LABELS[s]}
          </option>
        ))}
      </select>
      {error && (
        <span role="alert" className="text-xs text-destructive">
          {error}
        </span>
      )}
    </span>
  );
}
