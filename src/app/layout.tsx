import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";

import { AiChat } from "@/components/ai-chat";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { aiChatAvailable, aiChatGreeting } from "@/lib/ai-chat";
import { openingHoursSchema } from "@/lib/hours";
import { site } from "@/site.config";
import "./globals.css";

// Per-client fonts: swap these two for the client's brand (any next/font/google font).
const body = Inter({ variable: "--font-body", subsets: ["latin"] });
const heading = Plus_Jakarta_Sans({ variable: "--font-heading", subsets: ["latin"] });

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: { default: `${site.name}: ${site.tagline}`, template: `%s | ${site.name}` },
  description: site.description,
  openGraph: { type: "website", siteName: site.name, url: site.url },
};

// LocalBusiness structured data: helps Google show the business in local results and Maps.
const a = site.address;
const jsonLd = {
  "@context": "https://schema.org",
  "@type": site.schemaType,
  name: site.name,
  url: site.url,
  telephone: site.phone,
  email: site.email,
  description: site.description,
  areaServed: site.areaServed,
  priceRange: site.priceRange,
  address: {
    "@type": "PostalAddress",
    ...(a.street ? { streetAddress: a.street } : {}),
    addressLocality: a.city,
    addressRegion: a.region,
    postalCode: a.postalCode,
    addressCountry: a.country,
  },
  openingHoursSpecification: openingHoursSchema(),
  sameAs: [site.googleProfileUrl, ...site.socials.map((s) => s.href)].filter(Boolean),
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${body.variable} ${heading.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
        <SiteHeader />
        <main className="flex-1">{children}</main>
        <SiteFooter />
        {aiChatAvailable() && <AiChat greeting={aiChatGreeting()} businessName={site.shortName} />}
      </body>
    </html>
  );
}
