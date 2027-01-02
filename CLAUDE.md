# CLAUDE.md

Guidance for Claude when working in this repo. Keep it short; update it whenever Claude gets something wrong twice.

@AGENTS.md

## Business context
- This is a client website built by **Askale** (Austin's agency: websites + simple automations for local businesses in Richardson and Irving, TX) from the `askale-starter` template.
- All business info (name, phone, address, hours, services, copy, automation switches) lives in `src/site.config.ts`. Read it first; never hardcode it elsewhere.
- Favor simple, fast, maintainable pages. Local SEO matters: real business details, LocalBusiness schema, fast mobile load.
- The client logs in at `/admin` (magic link). Role `admin` = Askale, `client` = the business. Clients never use Supabase directly.
- New client setup: `docs/new-client-checklist.md`. Automations: `docs/automations.md`.

## Brand
- Each client has its own colour tokens in `src/app/globals.css` (mirrored in `site.brand` for emails) and fonts in `src/app/layout.tsx`. Change those, not components.
- The `apple-design` skill guides motion, interaction and typography craft.

## Stack
- Next.js 16 (App Router, `cacheComponents` on) + TypeScript (strict) + Tailwind CSS v4 + shadcn/ui
- Next 16 renamed `middleware.ts` to `proxy.ts`. Check `node_modules/next/dist/docs/` before using an API you remember from older versions.
- Supabase (Postgres, Auth, RLS), Resend for email, Cal.com for booking, Upstash for rate limiting and cache, Inngest for background jobs, Sentry for errors, Better Stack for uptime
- Twilio for texts and missed-call text-back (optional modules)
- Hosted on Vercel; domain + DNS on Porkbun

## Commands
- `npm run dev`: local dev server
- `npm run build`: production build (must pass before a PR)
- `npm run lint`: lint
- `npm run typecheck`: generate route types, then type check
- `npm test`: unit tests (Vitest, `tests/unit/`). Add tests with every feature, including edge cases (time zones, empty data, modules off). CI runs lint, typecheck, test, build and a gitleaks secret scan on every PR

## Project layout
- `src/app/`: routes (server components by default; add `"use client"` only when needed)
- `src/components/ui/`: shadcn components (ours to edit)
- `src/components/`: site components
- `src/lib/`: helpers (`supabase/admin.ts` is server-only, `rate-limit.ts`, `turnstile.ts`, `contact-schema.ts`, `messaging/` for SMS + email)
- `src/inngest/`: background job client and event list; `src/modules/`: the job functions (core + automation modules), served at `/api/inngest`
- `src/emails/`: email templates
- `supabase/migrations/`: all schema changes, as SQL migrations
- `docs/`: setup guides (start with `docs/new-client-checklist.md`; CRM in `docs/crm.md`)
- `src/site.config.ts`: all brand and business content
- `src/app/globals.css`: brand color tokens (change colors there, not in components)

## Required on every build
No site launches without all eleven: rate limiting (Upstash), RLS on every table, caching, async jobs (Inngest), k6 load test, authentication for admin areas, secrets in env only (gitleaks in CI), Sentry, Better Stack uptime, Zod validation + Turnstile on public forms, backups with a tested restore.

## Rules
- Never commit secrets. Env vars live in `.env.local` and Vercel; list every key (no values) in `.env.example`. Only `NEXT_PUBLIC_` values reach the browser.
- Every table gets RLS enabled with explicit policies in the same migration. Schema changes only via migrations.
- Validate every form and API input on the server with Zod.
- Slow work (emails, texts, AI calls, reports) runs in background jobs, never inside a request. Every text goes through `sendSms()` (consent, STOP list, monthly cap, logging).
- Use shadcn components before writing custom UI. Mobile-first: check every page at 375px.
- Keep PRs small and focused; describe what changed for the user, then how.

## Ask before
- Deleting data or running destructive migrations
- Changing auth, payment, or email-sending settings
- Adding paid services or new dependencies with large footprints
