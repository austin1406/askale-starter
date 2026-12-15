"use client";

import Link from "next/link";
import { Suspense } from "react";
import { usePathname } from "next/navigation";
import { Menu } from "lucide-react";

import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import { site } from "@/site.config";

const nav = site.nav;

/**
 * The pathname is only used to highlight the current page. Pages with a dynamic URL that isn't
 * known at build time (e.g. /admin/contacts/[id]) can't read it while prerendering, so those
 * show the same header without a highlight until it streams in. Static pages are unaffected.
 */
export function SiteHeader() {
  return (
    <Suspense fallback={<HeaderView pathname="" />}>
      <HeaderWithPath />
    </Suspense>
  );
}

function HeaderWithPath() {
  return <HeaderView pathname={usePathname()} />;
}

function HeaderView({ pathname }: { pathname: string }) {
  return (
    <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href="/"
          aria-label={`${site.name} home`}
          className="rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
        >
          <Logo />
        </Link>

        <nav aria-label="Main" className="hidden items-center gap-1 md:flex">
          {nav.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "rounded-full px-3.5 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  active ? "bg-muted text-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <a
            href={`tel:${site.phone}`}
            className="hidden rounded-full px-3 py-2 text-sm font-medium hover:bg-muted lg:inline-flex focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {formatPhone(site.phone)}
          </a>
          <Button asChild size="sm" className="hidden sm:inline-flex">
            <Link href={site.bookingUrl}>{site.ctaLabel}</Link>
          </Button>

          {/* Mobile menu: native <details>. Keyed on pathname so it closes on navigation. */}
          <details key={pathname} className="group relative md:hidden">
            <summary
              aria-label="Open menu"
              className="flex size-9 cursor-pointer list-none items-center justify-center rounded-full border border-border bg-card [&::-webkit-details-marker]:hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <Menu className="size-4" />
            </summary>
            <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-border bg-card p-2 shadow-[var(--shadow-float)]">
              {nav.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "block rounded-xl px-3 py-2.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      active ? "bg-muted text-foreground" : "hover:bg-muted",
                    )}
                  >
                    {item.label}
                  </Link>
                );
              })}
              <a href={`tel:${site.phone}`} className="block rounded-xl px-3 py-2.5 text-sm hover:bg-muted">
                Call {formatPhone(site.phone)}
              </a>
              <Button asChild size="sm" className="mt-2 w-full">
                <Link href={site.bookingUrl}>{site.ctaLabel}</Link>
              </Button>
            </div>
          </details>
        </div>
      </div>
    </header>
  );
}
