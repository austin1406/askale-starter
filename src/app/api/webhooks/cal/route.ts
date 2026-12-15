import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

import { sendEvent } from "@/inngest/client";
import { toE164 } from "@/lib/phone";
import { getSupabaseAdmin } from "@/lib/supabase/admin";

/**
 * Cal.com webhook: Settings → Developer → Webhooks → subscriber URL https://<domain>/api/webhooks/cal,
 * secret = CAL_WEBHOOK_SECRET, events: Booking created, Booking rescheduled, Booking cancelled.
 * Saves the booking (and a lead), and hands reminders to the booking-reminders module.
 */
const attendee = z.object({
  name: z.string().max(100).optional(),
  email: z.string().max(254).optional(),
  phoneNumber: z.string().max(30).nullish(),
});
const body = z.object({
  triggerEvent: z.string(),
  payload: z
    .object({
      uid: z.string().max(200),
      title: z.string().max(200).optional(),
      startTime: z.string().datetime({ offset: true }).optional(),
      endTime: z.string().datetime({ offset: true }).optional(),
      attendees: z.array(attendee).optional(),
      responses: z.record(z.string(), z.unknown()).optional(),
      rescheduleUid: z.string().max(200).nullish(),
      fromReschedule: z.string().max(200).nullish(),
    })
    .passthrough(),
});

function validSignature(raw: string, signature: string | null) {
  const secret = process.env.CAL_WEBHOOK_SECRET;
  if (!secret || !signature) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(raw).digest("hex"));
  const given = Buffer.from(signature);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** The phone number field in Cal.com's booking form shows up in a few places depending on setup. */
function phoneFrom(p: z.infer<typeof body>["payload"]) {
  const r = p.responses ?? {};
  const fromResponses = ["attendeePhoneNumber", "phone", "phoneNumber"]
    .map((k) => r[k] as { value?: unknown } | string | undefined)
    .map((v) => (typeof v === "string" ? v : typeof v?.value === "string" ? v.value : null))
    .find(Boolean);
  return toE164(p.attendees?.[0]?.phoneNumber ?? fromResponses ?? null);
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (!validSignature(raw, request.headers.get("x-cal-signature-256"))) {
    return Response.json({ error: "bad signature" }, { status: 401 });
  }
  const parsed = body.safeParse(JSON.parse(raw));
  if (!parsed.success) return Response.json({ error: "unexpected payload" }, { status: 400 });

  const db = getSupabaseAdmin();
  if (!db) return Response.json({ error: "database not configured" }, { status: 503 });

  const { triggerEvent, payload: p } = parsed.data;

  if (triggerEvent === "BOOKING_CANCELLED") {
    await db.from("bookings").update({ status: "cancelled" }).eq("cal_uid", p.uid);
    return Response.json({ ok: true });
  }
  if (triggerEvent !== "BOOKING_CREATED" && triggerEvent !== "BOOKING_RESCHEDULED") {
    return Response.json({ ok: true, ignored: triggerEvent });
  }
  if (!p.startTime) return Response.json({ error: "missing startTime" }, { status: 400 });

  const oldUid = p.rescheduleUid ?? p.fromReschedule;
  if (triggerEvent === "BOOKING_RESCHEDULED" && oldUid) {
    await db.from("bookings").update({ status: "rescheduled" }).eq("cal_uid", oldUid);
  }

  const who = p.attendees?.[0];
  const email = who?.email?.trim().toLowerCase() || null;
  const phone = phoneFrom(p);

  // Link to an existing open lead with the same email/phone, or create one.
  let leadId: string | null = null;
  let newLead = false;
  if (email || phone) {
    const match = email ? db.from("leads").select("id").eq("email", email) : db.from("leads").select("id").eq("phone", phone!);
    const { data: existing } = await match.neq("stage", "lost").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (existing) {
      leadId = existing.id;
      await db.from("leads").update({ stage: "booked" }).eq("id", leadId).in("stage", ["new", "contacted", "quoted"]);
    } else {
      const { data } = await db
        .from("leads")
        .insert({ name: who?.name?.slice(0, 100) || null, email, phone, source: "booking", stage: "booked", message: p.title ?? "Online booking" })
        .select("id")
        .single();
      leadId = data?.id ?? null;
      newLead = Boolean(leadId);
    }
  }

  const { data: booking, error } = await db
    .from("bookings")
    .upsert(
      {
        cal_uid: p.uid,
        lead_id: leadId,
        title: p.title ?? null,
        name: who?.name?.slice(0, 100) ?? null,
        email,
        phone,
        starts_at: p.startTime,
        ends_at: p.endTime ?? null,
        status: "booked",
      },
      { onConflict: "cal_uid" },
    )
    .select("id")
    .single();
  if (error || !booking) {
    console.error("[cal] booking save failed", error?.message);
    return Response.json({ error: "save failed" }, { status: 500 }); // Cal.com retries
  }

  await sendEvent({ name: "booking/created", data: { bookingId: booking.id, startsAt: p.startTime } });
  if (newLead && leadId) await sendEvent({ name: "lead/created", data: { leadId } });
  return Response.json({ ok: true });
}
