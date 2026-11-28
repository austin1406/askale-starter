# Load testing (k6)

Before a site launches, and after big changes, run a load test to make sure it stays fast and
error-free with lots of people on it at once.

## Run it

GitHub → **Actions → Load test → Run workflow**. Type the live address in **Site to test** (e.g. `https://clientdomain.com`),
leave 50 visitors at the same time and click **Run workflow**. It takes about 5 minutes.

The test (`tests/load/site.js`) simulates visitors browsing the public pages (home, services, contact,
about, FAQ; update the list in the file if the client has other pages) with pauses like a real person, and about 1 in 10 visits also hits
`/api/health`, which reads the database. Traffic ramps up over 90 seconds, holds at the peak for
2 minutes, then ramps down.

## Pass or fail

The run is **green** when all of these hold, and **red** if any is broken:

| Check | Limit |
| --- | --- |
| Failed requests | under 1% |
| Page response time | 95% under 0.8 s, 99% under 2 s |
| Health check (database read) | 95% under 1.5 s |
| Page content checks | over 99% pass |

Open the run → **k6 load test** job → the **run-k6-action** step for the full summary (response times,
requests per second, any failed checks).

While it runs, keep an eye on the admin status panel: Uptime should stay green and Errors should
not jump. If the run is red, look at which line failed: slow pages usually mean a page stopped being
cached; failed requests usually show up in Sentry.

## Good to know

- 50 visitors at the same time is far more than a local business site normally sees, and a run is
  about 10,000 requests, well inside Vercel's free usage. Don't crank `peak_vus` into the thousands:
  Vercel may treat it as an attack and start challenging requests.
- The test never submits the contact form, so it creates no leads and sends no emails. The form
  is protected separately by rate limiting and Turnstile.
- Run it locally with [k6](https://grafana.com/docs/k6/latest/set-up/install-k6/):
  `k6 run -e BASE_URL=https://clientdomain.com tests/load/site.js`
- For a client site, run the workflow with that site's URL as `base_url` and add any of its extra pages to
  `PAGES` in the script.
