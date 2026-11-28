import { Suspense } from "react";

import { hasEnv } from "@/lib/env";
import { smsSentThisMonth } from "@/lib/messaging/sms";
import { cn } from "@/lib/utils";
import { MODULES } from "@/modules/registry";
import { site } from "@/site.config";

/** Which automations are on for this site, and how many texts are left this month. */
export function Automations({ showKeys }: { showKeys: boolean }) {
  return (
    <section aria-labelledby="automations-heading">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="automations-heading" className="font-display text-2xl font-semibold">
          Automations
        </h2>
        <Suspense fallback={<p className="font-mono text-xs text-muted-foreground">Texts this month: …</p>}>
          <TextCount />
        </Suspense>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2">
        {MODULES.map((mod) => {
          const on = site.modules[mod.id].enabled && !mod.planned;
          const missing = mod.needs.filter((k) => !hasEnv(k));
          const state = mod.planned ? "Coming soon" : !on ? "Off" : missing.length ? "Needs setup" : "On";
          return (
            <li key={mod.id} className="rounded-2xl border border-border bg-card p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="font-medium">{mod.name}</p>
                <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                  <span
                    aria-hidden
                    className={cn(
                      "size-2 rounded-full",
                      state === "On" ? "bg-success" : state === "Needs setup" ? "bg-warning" : "bg-muted-foreground/40",
                    )}
                  />
                  {state}
                </span>
              </div>
              <p className="mt-1 text-sm text-muted-foreground">{mod.what}</p>
              {showKeys && on && missing.length > 0 && (
                <p className="mt-2 font-mono text-xs text-warning">Missing: {missing.join(", ")}</p>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

async function TextCount() {
  const used = await smsSentThisMonth();
  return (
    <p className="font-mono text-xs text-muted-foreground">
      Texts this month: {used} / {site.smsMonthlyCap}
    </p>
  );
}
