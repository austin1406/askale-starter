import type { Metadata } from "next";
import { Clock, Mail, MapPin, MessageSquare, Phone } from "lucide-react";

import { CalEmbed } from "@/components/cal-embed";
import { ContactForm } from "@/components/contact-form";
import { hoursRows } from "@/lib/hours";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export const metadata: Metadata = {
  title: "Contact",
  description: `Call ${formatPhone(site.phone)} or message ${site.name}. Serving ${site.areaServed.slice(0, 2).join(" and ")}.`,
};

export default function ContactPage() {
  const a = site.address;
  const open = hoursRows().filter(([, h]) => h !== "Closed");
  return (
    <section className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 md:grid-cols-[1fr_1.2fr] md:py-24">
      <div>
        <h1 className="font-display text-[2.6rem] leading-[1.05] font-bold text-balance sm:text-6xl">Get in touch</h1>
        <p className="mt-5 text-lg text-muted-foreground text-pretty">
          Call, text or send a message. We&apos;ll get back to you fast.
        </p>
        <ul className="mt-8 space-y-4 text-muted-foreground">
          <li className="flex items-center gap-3">
            <Phone className="size-5 shrink-0 text-accent" />
            <a href={`tel:${site.phone}`} className="font-medium text-foreground hover:underline">
              {formatPhone(site.phone)}
            </a>
          </li>
          {site.phoneTakesTexts && (
            <li className="flex items-center gap-3">
              <MessageSquare className="size-5 shrink-0 text-accent" />
              <a href={`sms:${site.phone}`} className="hover:text-foreground">
                Text us at {formatPhone(site.phone)}
              </a>
            </li>
          )}
          <li className="flex items-center gap-3">
            <Mail className="size-5 shrink-0 text-accent" />
            <a href={`mailto:${site.email}`} className="hover:text-foreground">
              {site.email}
            </a>
          </li>
          <li className="flex items-center gap-3">
            <MapPin className="size-5 shrink-0 text-accent" />
            {a.street ? `${a.street}, ${a.city}, ${a.region}` : site.areaServed.join(" · ")}
          </li>
          <li className="flex items-start gap-3">
            <Clock className="mt-0.5 size-5 shrink-0 text-accent" />
            <span>
              {open.map(([d, h]) => (
                <span key={d} className="block">
                  {d.slice(0, 3)}: {h}
                </span>
              ))}
            </span>
          </li>
        </ul>
      </div>

      <div id="book" className="scroll-mt-24 space-y-6">
        <ContactForm />
        {site.calLink && (
          <div>
            <p className="mb-3 font-medium">Or pick a time yourself</p>
            <CalEmbed />
          </div>
        )}
      </div>
    </section>
  );
}
