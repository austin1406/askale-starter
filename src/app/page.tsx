import Link from "next/link";
import { ArrowRight, Check, Phone } from "lucide-react";

import { ClosingCta } from "@/components/marketing/closing-cta";
import { FaqList } from "@/components/marketing/faq-list";
import { Section, SectionHeader } from "@/components/marketing/section";
import { ServiceGrid } from "@/components/marketing/service-grid";
import { Testimonials } from "@/components/marketing/testimonials";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export default function Home() {
  return (
    <>
      <section className="mx-auto max-w-6xl px-4 pt-16 pb-20 sm:px-6 md:pt-24 md:pb-28">
        <div className="max-w-3xl animate-rise">
          <p className="text-sm font-medium text-accent">{site.hero.eyebrow}</p>
          <h1 className="font-display mt-4 text-[2.6rem] leading-[1.05] font-bold text-balance sm:text-6xl">{site.hero.title}</h1>
          <p className="mt-6 max-w-xl text-lg leading-relaxed text-muted-foreground text-pretty">{site.hero.body}</p>
          <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-center">
            <Button asChild size="lg">
              <Link href={site.bookingUrl}>
                {site.ctaLabel} <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <a href={`tel:${site.phone}`}>
                <Phone /> Call {formatPhone(site.phone)}
              </a>
            </Button>
          </div>
          <ul className="mt-10 flex flex-wrap gap-x-6 gap-y-2.5 border-t border-border pt-6 text-sm">
            {site.hero.points.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <Check className="size-4 text-accent" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <Section>
        <SectionHeader title="What we do" body={`Serving ${site.areaServed.join(", ")}.`} />
        <div className="mt-10">
          <ServiceGrid />
        </div>
      </Section>

      {site.testimonials.length > 0 && (
        <Section>
          <SectionHeader title="What customers say" />
          <div className="mt-10">
            <Testimonials />
          </div>
        </Section>
      )}

      {site.faqs.length > 0 && (
        <Section>
          <div className="grid gap-10 md:grid-cols-[1fr_1.4fr]">
            <SectionHeader title="Common questions" className="md:grid-cols-1" />
            <FaqList items={site.faqs.slice(0, 4)} />
          </div>
        </Section>
      )}

      <ClosingCta title="Ready when you are" body={`Call ${formatPhone(site.phone)} or send us a message. We reply fast.`} />
    </>
  );
}
