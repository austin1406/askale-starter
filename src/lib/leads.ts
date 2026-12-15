import { formatPhone } from "@/lib/phone";

/** Pipeline stages; must match the check constraint on public.leads.stage. */
export const LEAD_STAGES = ["new", "contacted", "quoted", "booked", "completed", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  quoted: "Quoted",
  booked: "Booked",
  completed: "Done",
  lost: "Lost",
};

export const SOURCE_LABELS: Record<string, string> = {
  website_form: "Website form",
  booking: "Online booking",
  missed_call: "Missed call",
  sms: "Text message",
  manual: "Added by hand",
};

export type Lead = {
  id: string;
  created_at: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  message: string | null;
  source: string;
  stage: LeadStage;
  sms_consent: boolean;
  contact_id?: string | null;
  completed_at?: string | null;
};

export type Booking = {
  id: string;
  title: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
  lead_id?: string | null;
  starts_at: string;
  status: "booked" | "cancelled" | "rescheduled";
};

export type MessageRow = {
  id: string;
  created_at: string;
  channel: "sms" | "email";
  direction: "outbound" | "inbound";
  kind: string;
  to_address: string;
  from_address: string | null;
  body: string;
  status: string;
};

/** A customer record: every lead (job) from the same phone or email is linked to one. */
export type Contact = {
  id: string;
  created_at: string;
  updated_at: string;
  name: string | null;
  email: string | null;
  phone: string | null;
};

export type ContactNote = {
  id: string;
  created_at: string;
  contact_id: string;
  lead_id: string | null;
  body: string;
  author_email: string | null;
};

/** What to call someone in a list: their name, else their phone or email. */
export function displayName(p: { name: string | null; phone: string | null; email: string | null }) {
  return p.name || (p.phone ? formatPhone(p.phone) : p.email) || "Unknown";
}
