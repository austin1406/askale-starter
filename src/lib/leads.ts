/** Pipeline stages; must match the check constraint on public.leads.stage. */
export const LEAD_STAGES = ["new", "contacted", "booked", "completed", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

export const STAGE_LABELS: Record<LeadStage, string> = {
  new: "New",
  contacted: "Contacted",
  booked: "Booked",
  completed: "Job done",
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
};

export type Booking = {
  id: string;
  title: string | null;
  name: string | null;
  email: string | null;
  phone: string | null;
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
