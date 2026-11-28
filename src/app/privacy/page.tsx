import type { Metadata } from "next";

import { formatPhone } from "@/lib/phone";
import { site } from "@/site.config";

export const metadata: Metadata = { title: "Privacy policy" };

// Plain-English starting point. Have the client read it, and adjust if they collect anything else.
export default function PrivacyPage() {
  return (
    <article className="mx-auto max-w-2xl px-4 py-16 sm:px-6 md:py-24 [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_p]:mt-3 [&_p]:text-muted-foreground">
      <h1 className="font-display text-5xl font-bold">Privacy policy</h1>
      <p>Last updated: November 2026</p>

      <h2>What we collect</h2>
      <p>
        When you fill in our contact form, book online, call or text us, we collect your name, email,
        phone number and your message, plus the details of any appointment you book.
      </p>

      <h2>How we use it</h2>
      <p>
        Only to reply to you, schedule and remind you about appointments, follow up on work we did for
        you, and ask for feedback. We never sell your information.
      </p>

      <h2>Text messages</h2>
      <p>
        If you tick the box on our form, call us, or text us, we may text you about your request and
        appointments. Message frequency varies. Message and data rates may apply. Reply STOP at any time
        to stop texts, or HELP for help. We never share your phone number or text consent with third
        parties for their marketing.
      </p>

      <h2>Who processes it</h2>
      <p>
        Your details are stored with Supabase (database). Emails are sent through Resend, texts and calls
        through Twilio, bookings are handled by Cal.com, and the site is hosted on Vercel.
      </p>

      <h2>Your choices</h2>
      <p>
        Email <a href={`mailto:${site.email}`}>{site.email}</a> or call {formatPhone(site.phone)} to see,
        correct or delete the information we hold about you.
      </p>
    </article>
  );
}
