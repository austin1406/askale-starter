# Askale starter

The template every Askale client site starts from: a fast local-business website with a lead form,
online booking, an admin dashboard for the client, optional automations (texts, reminders, reviews),
and all 11 must-haves built in.

**Starting a new client? Follow [docs/new-client-checklist.md](docs/new-client-checklist.md).**

## What's inside

| Part | Where |
|---|---|
| All business info, copy, hours, and automation switches | `src/site.config.ts` |
| Brand colours / fonts | `src/app/globals.css` / `src/app/layout.tsx` |
| Pages: home, services, about, FAQ, contact, privacy | `src/app/` |
| Contact form (Zod + Upstash rate limit + Turnstile + honeypot) | `src/components/contact-form.tsx`, `src/app/contact/actions.ts` |
| Client dashboard at `/admin` (magic-link login) with a CRM: pipeline, customers, tasks, inbox, quotes, reports | `src/app/admin/`, `docs/setup-admin.md`, `docs/crm.md` |
| Database tables + RLS | `supabase/migrations/` |
| Automation modules (Inngest) | `src/modules/`, `docs/automations.md` |
| Twilio + Cal.com webhooks | `src/app/api/twilio/`, `src/app/api/webhooks/cal/` |
| Health check for uptime monitoring | `src/app/api/health/route.ts` |
| CI (lint, types, build, gitleaks), nightly backups, k6 load test | `.github/workflows/`, `docs/backups.md`, `docs/load-testing.md` |
| Sentry | `instrumentation*.ts`, `sentry.*.config.ts`, `docs/setup-monitoring.md` |

## Run it locally

```bash
npm install
cp .env.example .env.local   # Windows: copy .env.example .env.local
npm run dev                  # http://localhost:3000
```

Everything works without keys: the form validates and says thanks, and each service switches on
when its keys are added.

## Improving the template

Fixes and features that every client should get go here first, then get copied into client repos
that want them. Keep anything client-specific out of this repo.
