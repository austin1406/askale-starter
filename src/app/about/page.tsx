import type { Metadata } from "next";

import { ClosingCta } from "@/components/marketing/closing-cta";
import { Testimonials } from "@/components/marketing/testimonials";
import { hoursRows } from "@/lib/hours";
import { site } from "@/site.config";

export const metadata: Metadata = { title: "About", description: site.about.body[0] };

export default function AboutPage() {
  return (
    <>
      <section className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1.4fr_1fr] md:py-24">
        <div>
          <h1 className="font-display text-[2.6rem] leading-[1.05] font-bold text-balance sm:text-6xl">{site.about.title}</h1>
          <div className="mt-6 space-y-4 text-lg text-muted-foreground text-pretty">
            {site.about.body.map((p) => (
              <p key={p}>{p}</p>
            ))}
          </div>
        </div>
        <div className="rounded-2xl border border-border bg-card p-6 self-start">
          <h2 className="font-semibold">Hours</h2>
          <table className="mt-3 w-full text-sm">
            <tbody>
              {hoursRows().map(([day, h]) => (
                <tr key={day} className="border-t border-border first:border-0">
                  <td className="py-2 text-muted-foreground">{day}</td>
                  <td className="py-2 text-right">{h}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {site.testimonials.length > 0 && (
        <section className="mx-auto max-w-6xl px-4 pb-20 sm:px-6">
          <Testimonials />
        </section>
      )}
      <ClosingCta title="Let's talk" body="Questions, quotes or bookings: we're happy to help." />
    </>
  );
}
