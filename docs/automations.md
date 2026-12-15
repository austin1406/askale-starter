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
| `reviewRequests` | Staff move a job to **Done** on the `/admin` pipeline | The Google review link, `delayHours` later | Inngest (+ Twilio to text) |
| `missedCallTextBack` | A call to the Twilio number isn't answered | A text to the caller (once per 12 h per number); the caller becomes a lead | Twilio, Inngest |
| `afterHoursReply` | Someone texts the Twilio number outside `hours` | A fixed "we're closed, we'll reply when we open" text (once per 12 h) | Twilio, Inngest |
| `rebookingReminders` | Job moved to **Done** | "Time for your next visit?" `afterDays` later | Inngest |
| `referralAsk` | Job moved to **Done** | A referral ask `afterDays` later | Inngest |
| `aiChat` | — | **Planned, not built yet.** The switch does nothing. | Claude API |

The three "after the job" modules each wait their delay and then check the job is still **Done**
before sending, so moving a card out of Done by mistake (before the wait is up) cancels them. A job
only starts them once, even if it's dragged in and out of Done again.

Always on (not modules): the business gets an email for every new lead, form visitors get a
confirmation email, and every text sent to the business number is forwarded to the business's inbox.

## Rules built in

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

## Testing a module

Run the site locally with `npx inngest-cli@latest dev` in a second terminal (`INNGEST_DEV=1` in
`.env.local`), submit the form, and watch the run at http://localhost:8288. Sleeps can be skipped
from the Inngest dev UI. Without Twilio keys, texts are logged as "not configured" instead of sent.

## Adding a new module later

1. Add its settings to `site.modules` in `src/site.config.ts` (with `enabled`).
2. Write the function in `src/modules/automations.ts` (copy the closest one), add it to
   `automationFunctions`, and describe it in `src/modules/registry.ts`.
3. If it needs a new trigger, add the event to `SiteEvent` in `src/inngest/client.ts`.
4. Add a row to the table above.
