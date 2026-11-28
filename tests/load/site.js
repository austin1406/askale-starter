// k6 load test for the public site. Run it from GitHub: Actions → Load test → Run workflow.
// Locally: k6 run -e BASE_URL=https://clientdomain.com tests/load/site.js
//
// Simulates visitors browsing the public pages, ramping up to PEAK_VUS at the same time
// (default 50), and fails if more than 1% of requests error or pages get slow.
// It does NOT submit the contact form: that would create fake leads, send emails and
// hit Turnstile. The form's own limits are covered by rate limiting (Upstash).
import http from "k6/http";
import { check, group, sleep } from "k6";

if (!__ENV.BASE_URL) throw new Error("Set BASE_URL, e.g. -e BASE_URL=https://clientdomain.com");
const BASE_URL = __ENV.BASE_URL.replace(/\/$/, "");
const PEAK = Number(__ENV.PEAK_VUS || 50);

// Public pages (match site.nav in src/site.config.ts), roughly weighted by how often real visitors open them.
const PAGES = [
  ["/", 4],
  ["/services", 2],
  ["/contact", 2],
  ["/about", 1],
  ["/faq", 1],
];
const WEIGHTED = PAGES.flatMap(([path, weight]) => Array(weight).fill(path));

export const options = {
  scenarios: {
    visitors: {
      executor: "ramping-vus",
      startVUs: 0,
      stages: [
        { duration: "30s", target: Math.ceil(PEAK / 5) }, // warm up
        { duration: "1m", target: PEAK }, // ramp to peak
        { duration: "2m", target: PEAK }, // hold
        { duration: "30s", target: 0 }, // ramp down
      ],
      gracefulRampDown: "10s",
    },
  },
  thresholds: {
    http_req_failed: ["rate<0.01"], // under 1% errors
    "http_req_duration{kind:page}": ["p(95)<800", "p(99)<2000"], // cached pages are fast
    "http_req_duration{kind:health}": ["p(95)<1500"], // does a real database read
    checks: ["rate>0.99"],
  },
  summaryTrendStats: ["avg", "med", "p(90)", "p(95)", "p(99)", "max"],
};

export default function () {
  // A visit: land on 2-4 pages with "reading" pauses, like a real person.
  const pages = 2 + Math.floor(Math.random() * 3);
  for (let i = 0; i < pages; i++) {
    const path = WEIGHTED[Math.floor(Math.random() * WEIGHTED.length)];
    group(`page ${path}`, () => {
      const res = http.get(`${BASE_URL}${path}`, { tags: { kind: "page", name: path } });
      check(res, {
        "status is 200": (r) => r.status === 200,
        "is the real page": (r) => typeof r.body === "string" && r.body.includes("</html>"),
      });
    });
    sleep(1 + Math.random() * 3);
  }

  // About 1 in 10 visits also hits the health check (database read), like the uptime monitor.
  if (Math.random() < 0.1) {
    const res = http.get(`${BASE_URL}/api/health`, { tags: { kind: "health", name: "/api/health" } });
    check(res, { "health is ok": (r) => r.status === 200 });
  }
}
