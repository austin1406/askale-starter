import type { Metadata } from "next";

import { ClosingCta } from "@/components/marketing/closing-cta";
import { ServiceGrid } from "@/components/marketing/service-grid";
import { site } from "@/site.config";

export const metadata: Metadata = {
  title: "Services",
  description: `${site.services.map((s) => s.title).join(", ")} in ${site.areaServed.slice(0, 2).join(" and ")}.`,
};

export default function ServicesPage() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 md:py-24">
        <h1 className="font-display text-[2.6rem] leading-[1.05] font-bold sm:text-6xl">Services</h1>
        <p className="mt-5 max-w-xl text-lg text-muted-foreground text-pretty">
          Serving {site.areaServed.join(", ")}.
        </p>
        <div className="mt-12">
          <ServiceGrid />
        </div>
      </section>
      <ClosingCta title="Not sure what you need?" body="Tell us what's going on and we'll point you the right way." />
    </>
  );
}
