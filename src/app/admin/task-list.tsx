import Link from "next/link";

import { deleteTask, setTaskDone } from "@/app/admin/crm-actions";
import type { Task } from "@/lib/crm";
import { cn } from "@/lib/utils";
import { site } from "@/site.config";

const dueFmt = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: site.timeZone });

export type TaskRow = Task & { contact?: { id: string; label: string } | null };

/** Tasks with a tick box (done / not done) and a delete link. Overdue ones are flagged. */
export function TaskList({ tasks, empty }: { tasks: TaskRow[]; empty: string }) {
  if (tasks.length === 0) return <p className="text-sm text-muted-foreground">{empty}</p>;
  const now = new Date().getTime();
  return (
    <ul className="divide-y divide-border rounded-2xl border border-border bg-card">
      {tasks.map((t) => {
        const overdue = !t.done_at && new Date(t.due_at).getTime() < now;
        return (
          <li key={t.id} className="flex items-start gap-3 px-4 py-3">
            <form action={setTaskDone}>
              <input type="hidden" name="id" value={t.id} />
              <input type="hidden" name="done" value={t.done_at ? "false" : "true"} />
              <button
                type="submit"
                aria-label={t.done_at ? `Mark "${t.title}" not done` : `Mark "${t.title}" done`}
                className={cn(
                  "mt-0.5 flex size-5 items-center justify-center rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  t.done_at ? "border-success bg-success text-white" : "border-input bg-background hover:border-accent",
                )}
              >
                {t.done_at && (
                  <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden>
                    <path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                )}
              </button>
            </form>
            <div className="min-w-0 flex-1">
              <p className={cn("text-sm", t.done_at && "text-muted-foreground line-through")}>{t.title}</p>
              <p className="mt-0.5 flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground">
                <time dateTime={t.due_at} className={overdue ? "font-semibold text-destructive" : undefined}>
                  {overdue ? "Overdue · " : ""}
                  {dueFmt.format(new Date(t.due_at))}
                </time>
                {t.contact && (
                  <Link href={`/admin/contacts/${t.contact.id}`} className="underline underline-offset-4">
                    {t.contact.label}
                  </Link>
                )}
              </p>
            </div>
            <form action={deleteTask}>
              <input type="hidden" name="id" value={t.id} />
              <button type="submit" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-destructive">
                Delete
              </button>
            </form>
          </li>
        );
      })}
    </ul>
  );
}
