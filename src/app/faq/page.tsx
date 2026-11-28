import type { Metadata } from "next";

import { ClosingCta } from "@/components/marketing/closing-cta";
import { FaqList, faqJsonLd } from "@/components/marketing/faq-list";
import { site } from "@/site.config";

export const metadata: Metadata = { title: "FAQ", description: `Answers to common questions about ${site.name}.` };

export default function FaqPage() {
  return (
    <>
      <section className="mx-auto max-w-3xl px-4 py-16 sm:px-6 md:py-24">
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd()) }} />
        <h1 className="font-display text-[2.6rem] leading-[1.05] font-bold sm:text-6xl">Questions</h1>
        <div className="mt-10">
          <FaqList />
        </div>
      </section>
      <ClosingCta title="Didn't see your question?" body="Send it over and we'll answer quickly." />
    </>
  );
}
