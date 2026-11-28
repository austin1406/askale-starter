import { Star } from "lucide-react";

import { site } from "@/site.config";

export function Testimonials() {
  if (site.testimonials.length === 0) return null;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {site.testimonials.map((t) => (
        <figure key={t.name} className="rounded-2xl border border-border bg-card p-6">
          <div className="flex gap-0.5 text-accent" aria-label="5 stars">
            {Array.from({ length: 5 }).map((_, i) => (
              <Star key={i} className="size-4 fill-current" />
            ))}
          </div>
          <blockquote className="mt-4 text-lg text-pretty">&ldquo;{t.quote}&rdquo;</blockquote>
          <figcaption className="mt-4 text-sm text-muted-foreground">
            {t.name} · {t.detail}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
