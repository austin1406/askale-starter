# New client checklist

Every step to go from "client signed" to "site live with all 11 must-haves", in order.
Copy this list into the client's thread or a note and tick as you go.
Time: about 2–3 hours of setup spread over the build, plus waiting on DNS and Twilio approval.

**Names used below**: `clientdomain.com` = the client's domain, `client-slug` = a short lowercase
name like `example-plumbing` (used for the repo, Vercel, Supabase, Sentry and Inngest so it's easy
to find everything).

**One account each, shared by every client** (create once, then reuse): GitHub, Vercel, Supabase,
Resend, Upstash, Cloudflare (Turnstile), Inngest, Sentry, Better Stack, Twilio, Cal.com (if you set up
booking yourself). Every key goes in Vercel's Environment Variables, never in the code.

---

## Phase 0 · At signing (day 0)

- [ ] **Deposit paid** (50% Stripe invoice).
- [ ] **Collect from the client**: business name, phone, email, address (or "service area only"),
      hours, services with one-line descriptions, 2–3 real reviews (with permission), about text,
      logo, photos, brand colours, Google Business Profile link and its "Ask for reviews" link.
- [ ] **Before numbers** (5 min on the kickoff call). Ask, and write the answers in `results.before`
      in `src/site.config.ts` with today's date as `collectedOn`. Their best guess is fine; skip a
      question they can't answer (leave it `null`).
      1. About how many leads or calls asking for work do you get a month?
      2. About how many calls do you miss in a typical week?
      3. How many Google reviews do you have, and what's the rating? (Check their profile together.)
      4. If you take bookings: about how many customers don't show up a month?
      These feed the "Since we launched" section of their monthly report.
- [ ] **Client buys their domain** in their own registrar account (Porkbun, GoDaddy, Namecheap…).
      They keep it in their name. Don't connect anything yet.
- [ ] **Automations plan only**: start Twilio **A2P 10DLC** registration now, it takes days to weeks
      (see `docs/automations.md` → Wiring Twilio, step 4). You need the client's legal business name,
      EIN (or sole-prop details), address and website URL.

## Phase 1 · Create the repo (5 min)

- [ ] Go to https://github.com/austin1406/askale-starter → green **Use this template** button →
      **Create a new repository**.
- [ ] Owner `austin1406`, Repository name `client-slug`, choose **Private** → **Create repository**.
- [ ] On your laptop: `git clone https://github.com/austin1406/client-slug` then `cd client-slug`,
      `npm install`, `copy .env.example .env.local` (Windows) and `npm run dev`. Open
      http://localhost:3000: you should see the Example Plumbing site.

## Phase 2 · Make it theirs (1–3 h, usually with Claude Code)

- [ ] `src/site.config.ts`: replace every **EXAMPLE** line (name, `slug` = client-slug, phone, email,
      address, hours, services, reviews, about, FAQs, `schemaType`, `googleReviewUrl`). Set `url` to
      `https://client-slug.vercel.app` for now.
- [ ] **Modules**: website-only plan → set every `enabled` to `false`. Automations plan → switch on
      what you agreed (offer 1–3 first) and tweak the message wording with the client. If `phone` is
      the Twilio number, set `phoneTakesTexts: true` so /contact shows "Text us". Tweak
      `crm.savedReplies` with the owner (their name, usual arrival time).
- [ ] Give the owner their short review link, `<domain>/review` (works once `googleReviewUrl` is set),
      for cards, invoices and QR codes.
- [ ] **CRM** (`crm` in the same file, details in `docs/crm.md`): website-only plan → `inbox.enabled: false`.
      Paid upgrades (`quotes`, `reports`, `import`) stay `false` unless the client bought them.
      Quotes → also do the Stripe steps in `docs/crm.md` at launch.
- [ ] `src/app/globals.css`: brand colours (and the same values in `site.brand` in the config).
- [ ] `src/app/layout.tsx`: the two fonts. Logo file in `public/` (see `src/components/logo.tsx`).
      Replace `src/app/icon.svg` with their icon.
- [ ] Pages: add or remove pages to fit; keep `site.nav` and `tests/load/site.js` in step.
- [ ] Check every page at 375 px wide (phone) and on desktop.
- [ ] `npm run lint`, `npm run typecheck`, `npm run build` all pass → commit and push to `main`.

## Phase 3 · Supabase (15 min)

- [ ] supabase.com → **New project**. Name `client-slug`, a strong database password (save it in your
      password manager, you need it for backups), Region **East US (Ohio)** or the closest US region,
      Free plan → **Create new project**. Wait ~2 minutes.
- [ ] Create the tables: left sidebar **SQL Editor → New query**. Open
      `supabase/migrations/20261128000000_starter_schema.sql`, copy all of it, paste, **Run**.
      Then do the same, in order, for every later file in `supabase/migrations/` (e.g.
      `20261205000000_contacts_and_pipeline.sql` and `20261207000000_crm_upgrades.sql`, the CRM).
      You should see "Success. No rows returned".
- [ ] Check RLS: **Database → Tables**. `leads`, `bookings`, `messages`, `sms_opt_outs`, `contacts`,
      `contact_notes`, `tasks`, `quotes` all show
      **RLS enabled**. Also run **Advisors → Security Advisor**: no errors.
- [ ] Keys: **Project Settings → API Keys**. Note the Project URL, the publishable/anon key and the
      secret/service_role key (for Phase 4).
- [ ] Admin login: follow `docs/setup-admin.md` steps 1, 2, 3, 5 and 6 for **your own** account now
      (step 4, SMTP, and the client's account come at launch).

## Phase 4 · Vercel + the core services (30 min)

Create each service's piece, then add all keys to Vercel in one go.

- [ ] **Resend**: resend.com → **API Keys → Create API key**, name `client-slug`, Sending access →
      copy. Until the client's domain is verified, `CONTACT_FROM_EMAIL` =
      `Business Name <onboarding@resend.dev>` (only delivers to your own email, fine for testing).
- [ ] **Upstash**: console.upstash.com → **Redis → Create Database**, name `client-slug`, region
      `us-east-1`, Free → open it → **REST API** section → copy URL and token.
- [ ] **Turnstile**: dash.cloudflare.com → **Turnstile → Add widget**, name `client-slug`, hostnames
      `client-slug.vercel.app` and `localhost` (add `clientdomain.com` at launch), Managed →
      **Create** → copy site key and secret key.
- [ ] **Sentry**: sentry.io → **Projects → Create Project** → Next.js, name `client-slug` → copy
      the DSN. (`SENTRY_AUTH_TOKEN` / `SENTRY_ORG` are the same as askale.app.)
- [ ] **Vercel**: vercel.com → **Add New… → Project** → Import `client-slug` → Framework Next.js →
      open **Environment Variables** and add every key below → **Deploy**.

  | Key | Value | Plan |
  |---|---|---|
  | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL | all |
  | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase publishable/anon key | all |
  | `SUPABASE_SERVICE_ROLE_KEY` | Supabase secret/service_role key | all |
  | `RESEND_API_KEY` | Resend key | all |
  | `CONTACT_TO_EMAIL` | where the client wants new-lead emails | all |
  | `CONTACT_FROM_EMAIL` | `Business Name <onboarding@resend.dev>` for now | all |
  | `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Upstash | all |
  | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Turnstile | all |
  | `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_AUTH_TOKEN`, `SENTRY_ORG`, `SENTRY_PROJECT` | Sentry (project = `client-slug`) | all |
  | `BETTERSTACK_API_TOKEN`, `SENTRY_READ_TOKEN`, `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID`, `VERCEL_TEAM_ID`, `RESEND_ADMIN_API_KEY` | same tokens as askale.app; project ID from this project's Settings | all (System status) |
  | `TWILIO_*`, `CAL_WEBHOOK_SECRET` | added at launch (Phase 6) | automations |

  `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` come in Phase 6. Tick **Production** for each
  (add Preview too if you want the form to work on preview links).
- [ ] **Let the client see it**: Vercel project → **Settings → Deployment Protection** → set
      Vercel Authentication so it only covers preview deployments (or turn it off), **Save**, so
      `https://client-slug.vercel.app` opens without a Vercel login. Send the client that link.
- [ ] Test on `client-slug.vercel.app`: submit the form → lead appears in `/admin`, you get the
      lead email. Sign in to `/admin` with your magic link.
- [ ] At handover, show the owner how to put the dashboard on their phone: open `/admin` in Safari
      → Share → **Add to Home Screen** (Android Chrome: menu → **Install app**). It opens full screen
      with their initial as the icon.
- [ ] Repo protection: GitHub repo → **Settings → Branches → Add branch ruleset** for `main` →
      require the **Lint, type check, build** and **Secret scan (gitleaks)** checks.

## Phase 5 · Client review

- [ ] Walk the client through the preview link. Two rounds of changes.
- [ ] Client approves in writing (email or text is fine).
- [ ] **Final 50% invoice sent and paid.** Don't connect the domain before it's paid.

## Phase 6 · Launch day (1–2 h, plus DNS wait)

**Domain**
- [ ] Vercel project → **Settings → Domains → Add** `clientdomain.com` (say yes to also adding
      `www` and redirecting it). Vercel shows the DNS records to add.
- [ ] Client logs in to their registrar (do this together on a call, or they add you as a
      helper) → DNS → add exactly the records Vercel shows (an **A** record for the root, a
      **CNAME** for `www`). Delete any old A/CNAME records for the same names, and turn off the
      registrar's "parking" or URL forwarding.
- [ ] Wait until Vercel shows both domains **Valid Configuration** (minutes to a few hours).
- [ ] `src/site.config.ts`: set `url` to `https://clientdomain.com` and `results.launchedOn` to
      today's date, push.

**Email**
- [ ] Resend → **Domains → Add Domain** `clientdomain.com` → add the shown DNS records (MX, TXT/SPF,
      DKIM) at the client's registrar → **Verify**.
- [ ] Vercel: `CONTACT_FROM_EMAIL` = `Business Name <hello@clientdomain.com>` (any address on the domain).
- [ ] Supabase: `docs/setup-admin.md` step 4 (custom SMTP) and step 2 (Site URL = the domain).
- [ ] Create the client's admin account: `docs/setup-admin.md` steps 5–6 with role `client`.

**Bots and jobs**
- [ ] Turnstile widget → add hostname `clientdomain.com`.
- [ ] **Inngest**: app.inngest.com → **Production** → **Apps → Sync new app** → URL
      `https://clientdomain.com/api/inngest` → **Sync app**. Copy the Event key (**Manage → Event Keys**)
      and Signing key (**Manage → Signing Key**) into Vercel as `INNGEST_EVENT_KEY` and
      `INNGEST_SIGNING_KEY` (same keys as askale.app if you already have them), then redeploy and
      **Resync** the app. It shows up named after `site.slug`.

**Automations plan only** (`docs/automations.md` has the details)
- [ ] Twilio: buy the number, set the Voice and Messaging webhooks, add `TWILIO_ACCOUNT_SID`,
      `TWILIO_AUTH_TOKEN`, `TWILIO_PHONE_NUMBER`, `TWILIO_FORWARD_TO` in Vercel, plus
      `OWNER_ALERT_PHONE` if new-lead texts should go to a different phone.
- [ ] A2P 10DLC campaign **approved** and the number attached to it.
- [ ] Cal.com webhook + `CAL_WEBHOOK_SECRET` (booking reminders).
- [ ] Text assistant, if on (`modules.textAssistant`): `ANTHROPIC_API_KEY`, the owner's cell as
      `OWNER_ALERT_PHONE` (or `ASSISTANT_OWNER_PHONES`), and `CAL_API_KEY` + `CAL_OWNER_EMAIL` to move
      bookings. Have the owner save the business number as "My Assistant" and text it `help`.
- [ ] Redeploy. `/admin` → **Automations** shows every module you switched on as **On**
      (not "Needs setup").
- [ ] Test each: call the number and don't answer (text-back), text it after hours, make a test
      booking, drag a test job to **Done** on the pipeline (review request). Text assistant: from the
      owner's phone text `today`, then reply to the test lead and move the test booking (each with the code). Then delete the test leads.

**Monitoring**
- [ ] **Better Stack**: uptime.betterstack.com → **Monitors → Create monitor** → URL
      `https://clientdomain.com`, check every 3 min, alert by email → **Create**. Again for
      `https://clientdomain.com/api/health` with "URL becomes unavailable".
- [ ] **Sentry**: open the live site in Chrome → F12 → **Console** → run
      `setTimeout(() => { throw new Error("Sentry test") })`. Within a minute it shows in the
      `client-slug` Sentry project (tagged with the site name). Resolve it.

**Backups** (`docs/backups.md`)
- [ ] GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**:
      `SUPABASE_DB_URL` (Session pooler string; remove the `[ ]` around the password) and
      `BACKUP_PASSPHRASE` (new random passphrase, saved in your password manager).
- [ ] **Actions → Database backup → Run workflow**. Both jobs green = backup and restore test work.

**Load test** (`docs/load-testing.md`)
- [ ] **Actions → Load test → Run workflow**, Site to test `https://clientdomain.com`, 50 visitors.
      Green = pass. Keep the run link.

**Google**
- [ ] Google Search Console → **Add property** (Domain) → verify with the TXT record at the registrar
      → **Sitemaps** → submit `https://clientdomain.com/sitemap.xml`.
- [ ] Google Business Profile: website field = `https://clientdomain.com`.
- [ ] Check the business info with Google's Rich Results Test on the home page (LocalBusiness found).

## Phase 7 · Final check: the 11 must-haves

| # | Must-have | How to confirm |
|---|---|---|
| 1 | Rate limiting (Upstash) | Upstash keys set; 6 quick form sends → "Too many messages" |
| 2 | RLS on every table | Supabase Tables all show RLS enabled; Security Advisor clean |
| 3 | Caching | `npm run build` lists the public pages as ○ Static or ◐ Partial |
| 4 | Async jobs (Inngest) | App synced; a form send shows a `lead/created` run |
| 5 | k6 load test | Load test run green |
| 6 | Admin authentication | `/admin` in a private window redirects to login; magic link works |
| 7 | Secrets in env only | CI "Secret scan (gitleaks)" green; `.env.local` not in git |
| 8 | Sentry | Test error arrived in the `client-slug` project |
| 9 | Better Stack uptime | Both monitors green |
| 10 | Zod validation + Turnstile | Turnstile widget shows on the form; bad email gets an error |
| 11 | Backups with tested restore | "Database backup" run green (backup + restore test) |

- [ ] All 11 confirmed → the site is live.

## Phase 8 · Hand over

- [ ] Send the client: their `/admin` link and how to sign in (email link, no password), how to use
      the **Pipeline** (drag a job to Done to send the review request), **Customers** (notes, tags,
      tasks, job value) and, if in their plan, **Inbox**, quotes and **Reports**, and a short
      walkthrough video.
- [ ] Vercel: add `REPORT_COPY_TO` = your own email, so you get a hidden copy of their monthly
      report and can follow every client's results without logging in to each `/admin`.
- [ ] Put two check-ins on your calendar: **30 days** and **90 days** after launch (see below).
- [ ] Start the monthly care plan (Stripe Payment Link for $50 or $100).
- [ ] Add the client to the Project status dashboard.

## 30 and 90 days after launch (check-ins)

A 10-minute call or text with the owner, so their report shows real before-and-after numbers.

- [ ] Look up their Google review count and rating yourself.
- [ ] If they take bookings, ask about how many no-shows they had last month.
- [ ] Add a line to `results.checkIns` in `src/site.config.ts`, e.g.
      `{ on: "2027-02-15", googleReviews: 31, googleRating: 4.7, noShowsPerMonth: 1 }`, and push.
      Leads and missed calls come from the site automatically.
- [ ] Ask how it's going. Good numbers → ask for a short testimonial you can put on askale.app.
      Word results as "since we launched", never "we caused": the before figures are their estimates
      and other things change too (season, ads, word of mouth).

## Every month (maintenance)

- Merge Dependabot PRs once CI is green.
- Glance at `/admin` → System status: uptime, errors, deploys, jobs, emails, texts this month.
- Check the nightly backup emails (GitHub only emails on failure).
- Make the client's small text/photo changes.
