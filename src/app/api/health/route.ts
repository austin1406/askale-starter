import { connection } from "next/server";

import { touchRedis } from "@/lib/rate-limit";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Health check for uptime monitoring (Better Stack).
 *
 * Returns 200 when the app is up and the database and Redis answer, 503 otherwise.
 * The tiny database read and Redis write on every check also keep a free-plan Supabase
 * project from pausing and a free Upstash database from being archived for inactivity.
 * Redis counts as down only when it is configured: without Upstash keys (local dev)
 * rate limiting is skipped, so there is nothing to check.
 * It reveals no data: only statuses and the check time.
 */
export async function GET() {
  // Always run at request time; a prerendered health check would prove nothing.
  await connection();

  const checkedAt = new Date().toISOString();
  const headers = { "Cache-Control": "no-store" };

  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return Response.json({ status: "error", database: "not configured", checkedAt }, { status: 503, headers });
  }

  // Both checks run side by side so the health check stays fast.
  const [{ error }, redis] = await Promise.all([
    supabase.from("leads").select("id", { count: "exact", head: true }),
    touchRedis(),
  ]);
  if (error) console.error("[health] database check failed:", error.message);
  const database = error ? "unreachable" : "ok";

  // An unreachable Redis can break the contact form and admin sign-in (the rate limiter
  // throws), so it fails the check too, and Better Stack emails an alert.
  const ok = !error && redis !== "unreachable";
  return Response.json(
    { status: ok ? "ok" : "error", database, redis, checkedAt },
    { status: ok ? 200 : 503, headers },
  );
}
