# Automations (the $100/mo plan)

Every automation is a **module** you switch on or off per client in `src/site.config.ts` under
`modules`. Each module's message wording is right there too. Change it, commit, and the site
redeploys with the new setting. `/admin` shows which modules are On, Off, or "Needs setup"
(switched on but missing a key).

All modules run in the background on **Inngest** (so nothing slows the website), retry on their own,
and report to Sentry if they still fail. Every text and email they send is logged in the `messages`
table and shown on `/admin`.

| Module | Starts when | What it sends | Needs |
|---|---|---|---|
| `leadReply` | Someone fills in the form (or books online) | A text right away (if they ticked the SMS box), then a follow-up after `followUpAfterDays` if the lead is still "New" | Twilio, Inngest |
| `bookingReminders` | A Cal.com booking is made or moved | A text (or email) `hoursBefore` the appointment; skipped if it was cancelled or moved | Cal.com webhook, Twilio, Inngest |
| `reviewRequests` | Staff move a job to **Done** on the `/admin` pipeline | "How did we do?" with the Google review link, `delayHours` later. Every customer gets the same link; a reply ("could do better") reaches the owner by the forwarded email and the inbox | Inngest (+ Twilio to text) |
| `missedCallTextBack` | A call to the Twilio number isn't answered | A text to the caller (once per 12 h per number); the caller becomes a lead | Twilio, Inngest |
| `afterHoursReply` | Someone texts the Twilio number outside `hours` | With `ai: true` and `ANTHROPIC_API_KEY`: a short AI answer from the site's facts that says when you open; otherwise the fixed "we're closed" text (once per 12 h per number either way) | Twilio, Inngest (+ Claude key for AI) |
| `rebookingReminders` | Job moved to **Done** | "Time for your next visit?" `afterDays` later | Inngest |
| `referralAsk` | Job moved to **Done** | A referral ask `afterDays` later | Inngest |
| `textAssistant` | The owner texts the business number from their own phone | Answers ("today", "leads"), or a 4-digit code request before texting a lead or moving a booking. See [Text assistant](#text-assistant-run-it-by-text) | Twilio, Inngest, Claude key (+ Cal.com API key to move bookings) |
| `aiChat` | A visitor types in the "Ask us" bubble on any public page | A short answer from the site's own details, or a pointer to the phone, contact form or booking | Claude API key, Upstash |

The three "after the job" modules each wait their delay and then check the job is still **Done**
before sending, so moving a card out of Done by mistake (before the wait is up) cancels them. A job
only starts them once, even if it's dragged in and out of Done again.

Always on (not modules): the business gets an email for every new lead, form visitors get a
confirmation email, and every text sent to the business number is forwarded to the business's inbox.

Owner alerts (`site.ownerAlerts`):

- **New-lead text** (`newLeadText`): the owner's phone gets a text for every new lead (name, phone,
  where from, the first words, a link to the customer page). Goes to `OWNER_ALERT_PHONE`, or
  `TWILIO_FORWARD_TO` if that's empty. Needs Twilio, so in practice it's for automation clients.
  Counts toward `smsMonthlyCap` (usually 2 segments, about 2 cents).
- **Waiting-lead nudge** (`staleLeadHours`, default 2): if a lead is still **New** on the pipeline
  that many hours after it came in, the business gets one email reminder. Hours start when the
  business opens, so a 10 PM lead nudges the next morning. Moving the card to Contacted stops it.
  Email only, so it works on every plan. 0 turns it off.

The AI after-hours reply uses the same facts and model as the AI chat (`modules.aiChat.model`, Haiku
by default) but runs in the background, not in a request. If the AI call fails or declines, the
fixed text goes instead, so nobody is left without a reply.

## Rules built in

- **No review gating.** Never change `reviewRequests` to send only happy customers to Google, or to
  ask for a rating first and send only 4-5 stars there. Google's review policy prohibits "selectively
  soliciting positive reviews", and the FTC's 2024 rule bans suppressing negative ones. Unhappy
  customers can reply to the text, and the owner gets that reply.
- **Short review link.** `<domain>/review` redirects to `googleReviewUrl`. Put it on business cards,
  invoices, receipts or a QR code.
- **Consent.** Leads from the form are only texted if they ticked "Text me about my request".
  People who called or texted the business number can be texted back. Booking reminders go to the
  number given when booking. Everyone else gets the same message by email.
- **STOP.** A STOP reply is saved in `sms_opt_outs` and nobody texts that number again (Twilio also
  blocks it). START undoes it.
- **Monthly cap.** `smsMonthlyCap` (default 500) texts per month across all modules. After that,
  texts are skipped until the 1st. `/admin` shows the count.
- **No double texts.** Every send is an Inngest step, so a retry never repeats a text that went out.
- **Turning a module off** and redeploying also stops anything already waiting (each module checks
  its switch again right before it sends).

## Wiring Twilio (missed calls + texts)

1. In Twilio, buy a local number for the client (**Phone Numbers → Manage → Buy a number**, search by
   the client's area code, tick Voice + SMS).
2. Open the number → **Configure**:
   - **Voice → A call comes in**: Webhook, `https://clientdomain.com/api/twilio/voice`, HTTP POST
   - **Messaging → A message comes in**: Webhook, `https://clientdomain.com/api/twilio/sms`, HTTP POST
   - **Save configuration**.
3. Pick how calls reach the business:
   - **A. The Twilio number is the public number** (simplest): set `site.phone` to the Twilio number
     and `TWILIO_FORWARD_TO` to the owner's real phone. Calls ring the owner for 20 seconds; if
     nobody picks up, the caller gets the text.
   - **B. The business keeps its own number**: leave `TWILIO_FORWARD_TO` empty and have the owner turn
     on their carrier's "forward when unanswered" (conditional call forwarding) to the Twilio
     number. The code differs by carrier, so look it up or call the carrier. Every forwarded call
     gets the text.
4. **A2P 10DLC registration** is required before US texts are delivered reliably. Start it the day
   the client signs: Twilio → **Messaging → Regulatory Compliance → A2P 10DLC**, register the client's
   business as a brand and a "Customer care" or "Mixed" campaign. Use the opt-in wording from the
   contact form and the privacy page link. Approval can take a few days to a few weeks.

Twilio signs every webhook; the site rejects anything without a valid signature
(`src/lib/messaging/twilio.ts`). If you test on a different address than `site.url`, set
`TWILIO_WEBHOOK_BASE_URL` to it.

## Wiring Cal.com (booking reminders)

1. In the client's Cal.com event type → **Advanced** → **Booking questions**, make sure there is a
   **Phone number** question (so reminders can be texted).
2. Cal.com → **Settings → Developer → Webhooks → New**:
   - Subscriber URL: `https://clientdomain.com/api/webhooks/cal`
   - Secret: make a long random string, put the same value in `CAL_WEBHOOK_SECRET` on Vercel
   - Event triggers: **Booking Created**, **Booking Rescheduled**, **Booking Cancelled**
   - **Create Webhook**, then **Ping test** (should answer 200 or "ignored").

## AI chat

The `aiChat` module puts an "Ask us" bubble in the corner of every public page (not `/admin`).
It answers from `site.config.ts` only: description, services, areas, phone, email, hours, FAQs and
anything you add to `modules.aiChat.extraFacts` (prices, brands, policies). When it doesn't know,
it sends people to the phone number, the contact form or booking, so leads still arrive through the
form with Turnstile and the normal lead-reply texts. Nothing typed in the chat is stored.

Unlike the other modules it doesn't run on Inngest: the visitor is waiting, so `/api/chat` asks
Claude directly with a small reply budget and a 25-second timeout.

Setup:

1. Create a Claude API key at platform.claude.com (Askale's account; one key per client lets you
   see each client's spend) and add it to Vercel as `ANTHROPIC_API_KEY` (Production).
2. Fill in `faqs` and, if useful, `modules.aiChat.extraFacts`. The better these are, the better it answers.
3. Set `modules.aiChat.enabled: true`, adjust `greeting`, and deploy.
4. Ask it 5-10 real questions (including one it can't answer and one off-topic) before launch.

Limits that keep the bill bounded: 20 messages per visitor per 10 minutes, and
`monthlyMessageCap` (default 1,000) messages per month for the whole site, after which the bubble
says to call or use the form until the 1st. Both need Upstash, so in production the bubble stays
hidden without it. `model` defaults to Claude Haiku 5.5 ($0.10 / $0.50 per million tokens): a
typical message costs well under a tenth of a cent, so even a full month at the cap stays under $1.
A stronger model (Sonnet or Opus) can be set per client, at 20-40x the cost.

## Text assistant ("run it by text")

The owner runs the basics by texting the business's Twilio number from their own phone, with
nothing to install. They save the number as something like "My Assistant". Texts from any other
number are customers and are handled exactly as before.

What they can text (plain English works; one-word ones don't need AI):

| They text | It does |
|---|---|
| `today`, `tomorrow`, "what's on Friday?" | Lists that day's bookings (today to 2 weeks out) |
| `leads`, "any new leads?" | Lists leads still in **New** |
| "tell Maria I can come at 3" | Writes the text, shows it, waits for the code, then sends it (or emails if Maria never agreed to texts) and moves her to **Contacted** |
| "move Maria to 3 PM Thursday" | Shows old and new time, waits for the code, moves it on Cal.com, texts Maria the new time |
| `help` | Shows examples |
| `ok`, `thanks` | Nothing (saves a text) |

Anything else ("who hasn't paid?", "cancel Maria") gets "I can't do that by text yet" and a pointer to `/admin`.

Safeguards:

- **Owner only.** It answers only `ASSISTANT_OWNER_PHONES` (comma list), else `OWNER_ALERT_PHONE`,
  else `TWILIO_FORWARD_TO`. With none set, nobody can use it.
- **Code before any change.** Texting a customer or moving a booking is saved in `assistant_actions`
  and only runs after the owner texts back the 4-digit code. The code goes to the owner's real phone,
  so someone faking the owner's number can't see it. Codes last `confirmMinutes` (15), three wrong
  tries cancel it, a newer request replaces an older one, and NO cancels. Each change runs once,
  even if the code arrives twice. "Yes" alone gets "reply with the code".
- **Checks before acting.** Only customers and bookings that are really in the database can be picked
  (the AI sees labels like L1/B2, never ids). Moves into the past, more than 6 months out, or onto a
  booking that changed in the meantime are refused. Outside-hours times get a warning.
- **Limits.** `monthlyCommandCap` (300) owner texts a month, then one "use /admin" notice and silence
  until the 1st. Replies to the owner count toward `smsMonthlyCap` unless `countsTowardTextCap: false`.
  Texts to customers always count.
- STOP from the owner still opts them out of every text, including new-lead alerts.

Setup:

1. Twilio, Inngest and the SMS webhook as above, and `ANTHROPIC_API_KEY`.
2. Set the owner's cell (usually already there as `OWNER_ALERT_PHONE`).
3. To move bookings: a Cal.com API key as `CAL_API_KEY`, and the owner's Cal.com email as
   `CAL_OWNER_EMAIL` (otherwise Cal.com may ask the owner to confirm the new time). The Cal.com webhook
   must include **Booking rescheduled**, which updates our copy and the reminder.
4. Run the migration `20261230000000_owner_text_assistant.sql`, set `modules.textAssistant.enabled: true`,
   and deploy.
5. From the owner's phone: text `help`, `today`, `leads`, a reply to a test lead (then the code), and a
   move of a test booking (then the code). Check the test customer got the texts.

Cost: Claude Haiku reads each free-form text (well under a tenth of a cent). Each reply is one or two
Twilio segments (about 1-2 cents).

## Testing a module

Unit tests: `npm test` (Vitest, `tests/unit/`). They run in CI on every PR. The text assistant has
tests for each command, the code flow and its edge cases, with the database, Twilio, Claude and
Cal.com faked.

To try a module for real, run the site locally with `npx inngest-cli@latest dev` in a second terminal (`INNGEST_DEV=1` in
`.env.local`), submit the form, and watch the run at http://localhost:8288. Sleeps can be skipped
from the Inngest dev UI. Without Twilio keys, texts are logged as "not configured" instead of sent.

To try the text features (owner commands, missed-call text-back, after-hours replies) before
Twilio is set up or approved, use test mode and `npm run text`: see `docs/test-texts-locally.md`.

## Adding a new module later

1. Add its settings to `site.modules` in `src/site.config.ts` (with `enabled`).
2. Write the function in `src/modules/automations.ts` (copy the closest one), add it to
   `automationFunctions`, and describe it in `src/modules/registry.ts`.
3. If it needs a new trigger, add the event to `SiteEvent` in `src/inngest/client.ts`.
4. Add a row to the table above.
