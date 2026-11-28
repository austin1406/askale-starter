import { SERVICE_ICONS } from "@/components/marketing/service-icons";
import { Wrench } from "lucide-react";
import { site } from "@/site.config";

/** Services from site.config.ts as a card grid. */
export function ServiceGrid({ limit }: { limit?: number }) {
  const items = limit ? site.services.slice(0, limit) : site.services;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {items.map((s) => {
        const Icon = SERVICE_ICONS[s.icon] ?? Wrench;
        return (
          <div key={s.title} className="rounded-2xl border border-border bg-card p-6 transition-shadow hover:shadow-[var(--shadow-soft)]">
            <Icon className="size-5 text-accent" />
            <h3 className="mt-4 font-semibold tracking-tight">{s.title}</h3>
            <p className="mt-1.5 text-sm text-muted-foreground text-pretty">{s.body}</p>
          </div>
        );
      })}
    </div>
  );
}
