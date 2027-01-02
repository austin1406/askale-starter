# Test the text features on your laptop (no Twilio needed)

Try missed-call text-back, after-hours replies, owner alerts and "run it by text" before Twilio
is set up or the A2P 10DLC registration is approved. You type a pretend text in a terminal; the site
handles it exactly as if Twilio had delivered it, and the replies are logged instead of sent.
Nothing goes out to a real phone.

## One-time setup (10 min)

1. A Supabase project with every migration run (the demo's own project, never a client's live one).
2. In `.env.local`, besides the Supabase keys:

   ```
   SMS_TEST_MODE=1
   TWILIO_AUTH_TOKEN=local-test          # any made-up value; leave TWILIO_ACCOUNT_SID empty
   TWILIO_WEBHOOK_BASE_URL=http://localhost:3000
   OWNER_ALERT_PHONE=+12145550111        # pretend owner's cell (or your own)
   INNGEST_DEV=1
   ```

   Add `CAL_API_KEY` (a Cal.com test calendar) to try moving bookings, and `ANTHROPIC_API_KEY` for
   the AI after-hours reply.
3. Switch on the modules you want in `src/site.config.ts` (`enabled: true`).

## Each time

Three terminals in the project folder:

1. `npm run dev`
2. `npx inngest-cli@latest dev` (replies run as background jobs; watch them at http://localhost:8288)
3. Send pretend texts:

   ```
   npm run text -- "today"                                 # the owner texts the business number
   npm run text -- "leads"
   npm run text -- --from +12145550199 "do you fix water heaters?"   # a customer texts
   npm run text -- --missed-call --from +12145550199        # a customer calls, nobody answers
   ```

The script prints each reply as it's logged (to you, the customer, or the owner). Replies also show
in `/admin` (Inbox and Customers) and in the `npm run dev` window as `[sms test]`.

## Good things to try

- Owner: "today", "leads", move a booking, then reply with a **wrong** 4-digit code, then the right one.
- A customer texting "today" must be treated as a customer and never see bookings.
- A customer texting STOP, then something else: no more texts to them.
- Missed call twice in a row from the same number: only one text-back (12 h limit).
- A text outside `hours`: the after-hours reply.

## Notes

- The pretend texts are signed with `TWILIO_AUTH_TOKEN` the same way Twilio signs them, so the site's
  normal security check runs. A "rejected the signature" message means `TWILIO_WEBHOOK_BASE_URL`
  doesn't match the address you're hitting; fix it and restart `npm run dev`.
- Test texts count toward the monthly cap and sit in `public.messages` like real ones
  (`provider_id` starts with `test-`).
- `SMS_TEST_MODE` is ignored on Vercel Production, so a forgotten setting can't silence a live
  client's texts. Never set it on a client's project anyway.
- What this can't test: real carrier delivery, Twilio's own STOP handling, and the real phone
  call. Do those from your cell once the number is approved (or with Twilio's Virtual Phone).
