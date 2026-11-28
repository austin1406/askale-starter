import Link from "next/link";

import { Logo } from "@/components/logo";
import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export function SiteFooter() {
  const a = site.address;
  return (
    <footer className="border-t border-border bg-card">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-[1.4fr_1fr_1fr]">
        <div className="max-w-xs">
          <Logo />
          <p className="mt-4 text-sm text-muted-foreground">{site.description}</p>
        </div>
        <FooterCol title="Pages">
          {site.nav.map((n) => (
            <Link key={n.href} href={n.href}>
              {n.label}
            </Link>
          ))}
          <Link href="/privacy">Privacy</Link>
        </FooterCol>
        <FooterCol title="Contact">
          <a href={`tel:${site.phone}`}>{formatPhone(site.phone)}</a>
          <a href={`mailto:${site.email}`}>{site.email}</a>
          <span>
            {a.street && `${a.street}, `}
            {a.city}, {a.region} {a.postalCode}
          </span>
          {site.googleProfileUrl && <a href={site.googleProfileUrl}>Find us on Google</a>}
          {site.socials.map((s) => (
            <a key={s.href} href={s.href}>
              {s.label}
            </a>
          ))}
        </FooterCol>
      </div>
      <div className="border-t border-border">
        <p className="mx-auto max-w-6xl px-4 py-5 text-xs text-muted-foreground sm:px-6">
          © {site.name} · Serving {site.areaServed.slice(0, 2).join(" & ")}
        </p>
      </div>
    </footer>
  );
}

function FooterCol({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-sm font-medium">{title}</p>
      <div className="mt-3 flex flex-col gap-2.5 text-sm text-muted-foreground [&_a:hover]:text-foreground [&_a]:rounded-sm [&_a]:focus-visible:outline-none [&_a]:focus-visible:ring-2 [&_a]:focus-visible:ring-ring">
        {children}
      </div>
    </div>
  );
}
