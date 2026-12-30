# CRM in /admin

Every client gets a simple CRM in `/admin`. What's in it depends on their plan; the switches are in
`src/site.config.ts` under `crm`. Prices don't change: the basics come with every plan, and the
extras are either part of the automation plans or paid upgrades quoted per job.

| Feature | Where | Plan | Switch |
|---|---|---|---|
| Customers: one record per person, full history, notes, edit details | `/admin/contacts` | Every plan | always on |
| Pipeline board: New → Contacted → Quoted → Booked → Done, plus Lost | `/admin` | Every plan | always on |
| Tags, search, filter by tag, **CSV export** | `/admin/contacts` | Every plan | always on |
| Job value, **lifetime value**, **last visit** | customer page and list | Every plan | always on |
| **Tasks** and reminders, daily to-do list on the dashboard | `/admin`, customer page | Every plan | always on |
| Daily to-do email (7 AM, to `CONTACT_TO_EMAIL`) | email | Every plan | `crm.taskDigest` |
| **Monthly results email** (1st of the month, 8 AM): leads, jobs done, plus bookings, review requests, missed calls caught, texts used and chat messages for the modules that are on, and a "Since we launched" before-and-after table once `results` is filled in (optional hidden copy to `REPORT_COPY_TO`) | email to `CONTACT_TO_EMAIL` | Every plan | `crm.monthlyReport` |
| **Inbox**: text or email a customer from their page; list of conversations | `/admin/inbox`, customer page | Automation plans ($100 and $75/mo) | `crm.inbox` |
| **Saved replies**: one-tap starters above the message box (Got it, Book a time, On my way, Running late, Ask for a review), editable before sending | customer page | With the inbox | `crm.savedReplies` |
| **Quotes → Stripe invoices**, paid/unpaid on the customer | customer page | Paid upgrade | `crm.quotes` |
| **Reports**: leads by source, win rate, revenue, reply speed | `/admin/reports` | Paid upgrade | `crm.reports` |
| **CSV import** of an old customer list | `/admin/contacts/import` | Paid upgrade | `crm.import` |

Website-only clients: set `crm.inbox.enabled` to `false`. Keep `crm.monthlyReport` on: it leaves
out the automation lines by itself when those modules are off. Leave the paid upgrades `false` unless the
client pays for them.

## How it works

- **Customers.** Every lead (form, booking, missed call, text, added by hand) is linked to a customer
  by phone, then email, by a database trigger. A repeat customer's jobs, texts, emails, bookings,
  quotes, tasks and notes all show on one page. Editing a customer's phone or email updates their
  jobs, so automations reach the new details. Customers can't be deleted from `/admin` (on purpose).
- **Pipeline.** Drag a card (mouse/trackpad) or use its menu (phones, keyboard). Moving a job to
  **Done** starts the review request, rebooking reminder and referral ask that are switched on.
  Moving it back out before their wait is up cancels them; a job only starts them once.
- **Lifetime value** adds up the *job value* of every Done job (type it on the job, or it's filled in
  when a quote is paid). **Last visit** is the latest Done job or past booking.
- **Tasks** have a due date and time in the business's time zone. Overdue ones turn red. The daily
  email lists today's and overdue tasks, and isn't sent when there are none.
- **Inbox.** Messages go out in the background (Inngest). Texts use the same rules as the
  automations: only to customers who ticked the SMS box, called, or texted; STOP is respected; they
  count toward `smsMonthlyCap` (500). Hand-sent messages are also limited to 30 per user per 10 minutes.
  Emails are sent from `CONTACT_FROM_EMAIL` with replies going to `CONTACT_TO_EMAIL`, so customer
  replies land in the owner's normal inbox (incoming email isn't shown in `/admin`). Incoming texts
  are shown, and the inbox marks conversations waiting for a reply.
- **Quotes.** Build a quote from lines (description, quantity, price each), plus sales tax at
  `crm.quotes.taxRatePercent`. A quote moves its job to **Quoted**. Then:
  - **Email quote**: emails the quote to the customer to look over.
  - **Send Stripe invoice**: creates the invoice in the **client's** Stripe account and Stripe emails
    it (due in `daysUntilDue` days). No email on file? Share the invoice link shown on the quote.
  - **Mark paid**: for cash or check. **Cancel** also voids the Stripe invoice.
  When Stripe says the invoice is paid, the quote shows **Paid** and the job value is set.
- **Reports** cover the last 12 months, computed from the existing tables (nothing extra to set up).
  Reply speed is the middle time from a lead arriving to the first text or email they got; with the
  inbox on, it also shows the owner's own first reply.
- **CSV import** reads `name`, `phone`, `email`, `tags`, `notes` (header row, up to 1,000 rows,
  1 MB). Existing customers (same phone or email) aren't duplicated: they get the new tags and a
  missing name. Imported customers get no automatic messages.

## Setting up quotes → Stripe invoices (paid upgrade)

The client needs their own Stripe account (they get paid directly; Askale never touches the money).
Do this with them on a call.

1. Client's Stripe dashboard → **Developers → API keys → Create restricted key**. Name it
   "Website", set **Customers: Write** and **Invoices: Write** (everything else None) → **Create key**.
   Copy it into Vercel as `STRIPE_SECRET_KEY` (Production).
2. **Developers → Webhooks → Add endpoint**: URL `https://clientdomain.com/api/webhooks/stripe`,
   events `invoice.paid`, `invoice.voided`, `invoice.marked_uncollectible` → **Add endpoint**.
   Reveal the **Signing secret** and save it in Vercel as `STRIPE_WEBHOOK_SECRET`.
3. **Settings → Business → Branding**: their logo and colour (Stripe's invoice email uses it).
4. `src/site.config.ts`: `crm.quotes.enabled: true`, set `taxRatePercent` (Texas: the local rate,
   e.g. 8.25, if their service is taxable; ask their accountant) and `daysUntilDue`. Push, redeploy.
5. Test: make a $1 quote for yourself, **Send Stripe invoice**, pay it with a real card, check the
   quote shows **Paid**, then refund it in Stripe.

## Tables

`supabase/migrations/20261205000000_contacts_and_pipeline.sql` (contacts, notes, pipeline stage) and
`20261207000000_crm_upgrades.sql` (tags, job value, tasks, quotes, `messages.contact_id`, and the
`contact_stats` view). RLS is on for every table, staff-only, same as the rest of the template.
Staff can't write the Stripe fields on a quote; only the server can.
