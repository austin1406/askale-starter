import { z } from "zod";

import { validStripeSignature } from "@/lib/stripe";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Stripe webhook for the CRM's quote invoices (the client's own Stripe account).
 * Stripe → Developers → Webhooks → Add endpoint https://<domain>/api/webhooks/stripe,
 * events invoice.paid, invoice.voided, invoice.marked_uncollectible. Signing secret → STRIPE_WEBHOOK_SECRET.
 * Only invoices made from a quote (metadata.quote_id) are touched.
 */
const eventSchema = z.object({
  type: z.string().max(100),
  data: z.object({
    object: z
      .object({
        id: z.string().max(100),
        object: z.string().max(50),
        amount_paid: z.number().int().optional(),
        metadata: z.record(z.string(), z.string()).nullish(),
        status_transitions: z.object({ paid_at: z.number().nullish() }).partial().nullish(),
      })
      .passthrough(),
  }),
});

export async function POST(request: Request) {
  const raw = await request.text();
  if (!validStripeSignature(raw, request.headers.get("stripe-signature"))) {
    return Response.json({ error: "bad signature" }, { status: 400 });
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return Response.json({ error: "bad json" }, { status: 400 });
  }
  const parsed = eventSchema.safeParse(json);
  if (!parsed.success || parsed.data.data.object.object !== "invoice") return Response.json({ ok: true, ignored: true });

  const inv = parsed.data.data.object;
  const quoteId = inv.metadata?.quote_id;
  if (!quoteId || !z.string().uuid().safeParse(quoteId).success) return Response.json({ ok: true, ignored: "not a quote" });

  const db = getSupabaseAdmin();
  if (!db) return Response.json({ error: "database not configured" }, { status: 503 });
  const now = new Date().toISOString();

  if (parsed.data.type === "invoice.paid") {
    const paidAt = inv.status_transitions?.paid_at ? new Date(inv.status_transitions.paid_at * 1000).toISOString() : now;
    const { data: quote, error } = await db
      .from("quotes")
      .update({ status: "paid", paid_at: paidAt, updated_at: now })
      .eq("id", quoteId)
      .eq("stripe_invoice_id", inv.id)
      .select("lead_id, total_cents")
      .maybeSingle();
    if (error) return Response.json({ error: "save failed" }, { status: 500 }); // Stripe retries
    // The job is now worth what was paid (counts toward lifetime value once the job is Done).
    if (quote) await db.from("leads").update({ amount_cents: inv.amount_paid ?? quote.total_cents }).eq("id", quote.lead_id);
  } else if (parsed.data.type === "invoice.voided" || parsed.data.type === "invoice.marked_uncollectible") {
    await db.from("quotes").update({ status: "void", updated_at: now }).eq("id", quoteId).eq("stripe_invoice_id", inv.id).neq("status", "paid");
  }
  return Response.json({ ok: true });
}
