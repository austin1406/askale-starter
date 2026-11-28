-- Starter schema for a client site: leads, bookings, a log of every text/email sent,
-- and SMS opt-outs. RLS is on for every table, deny by default.
--
-- Who can see what:
--   * The website server writes with the service role key, which bypasses RLS.
--   * Signed-in staff (app_metadata.role = 'admin' for Askale, 'client' for the business owner)
--     can read everything below and update leads, through /admin. Nobody else can.
--   * The public anon key can neither read nor write any table.

-- Staff check, used by every policy. app_metadata can only be set with the service role,
-- never by the user, so this can't be faked from the browser.
create or replace function public.is_staff()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('admin', 'client'), false)
$$;

revoke all on function public.is_staff() from public, anon;
grant execute on function public.is_staff() to authenticated, service_role;

-- ── Leads ────────────────────────────────────────────────────────────────────
create table public.leads (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text check (char_length(name) <= 100),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 20), -- E.164
  message text check (char_length(message) <= 2000),
  source text not null default 'website_form'
    check (source in ('website_form', 'booking', 'missed_call', 'sms', 'manual')),
  stage text not null default 'new'
    check (stage in ('new', 'contacted', 'booked', 'completed', 'lost')),
  sms_consent boolean not null default false,
  completed_at timestamptz,
  constraint leads_has_contact check (email is not null or phone is not null)
);

create index leads_created_at_idx on public.leads (created_at desc);
create index leads_stage_idx on public.leads (stage);
create index leads_phone_idx on public.leads (phone);
create index leads_email_idx on public.leads (email);

alter table public.leads enable row level security;

create policy "Staff can read leads"
  on public.leads for select to authenticated
  using ((select public.is_staff()));

create policy "Staff can update leads"
  on public.leads for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- ── Bookings (from the Cal.com webhook) ──────────────────────────────────────
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  cal_uid text not null unique,
  lead_id uuid references public.leads (id) on delete set null,
  title text check (char_length(title) <= 200),
  name text check (char_length(name) <= 100),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 20),
  starts_at timestamptz not null,
  ends_at timestamptz,
  status text not null default 'booked' check (status in ('booked', 'cancelled', 'rescheduled'))
);

create index bookings_starts_at_idx on public.bookings (starts_at);
create index bookings_lead_id_idx on public.bookings (lead_id);

alter table public.bookings enable row level security;

create policy "Staff can read bookings"
  on public.bookings for select to authenticated
  using ((select public.is_staff()));

-- ── Messages (every automated text and email, in and out) ────────────────────
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  lead_id uuid references public.leads (id) on delete set null,
  channel text not null check (channel in ('sms', 'email')),
  direction text not null check (direction in ('outbound', 'inbound')),
  kind text not null check (char_length(kind) <= 50), -- which module sent it, e.g. 'lead_reply'
  to_address text not null check (char_length(to_address) <= 254),
  from_address text check (char_length(from_address) <= 254),
  body text not null check (char_length(body) <= 2000),
  status text not null default 'sent' check (status in ('sent', 'received', 'failed', 'skipped')),
  provider_id text check (char_length(provider_id) <= 100)
);

create index messages_created_at_idx on public.messages (created_at desc);
create index messages_lead_id_idx on public.messages (lead_id);
create index messages_to_kind_idx on public.messages (to_address, kind, created_at desc);

alter table public.messages enable row level security;

create policy "Staff can read messages"
  on public.messages for select to authenticated
  using ((select public.is_staff()));

-- ── SMS opt-outs (STOP replies). Server only: no policies. ───────────────────
create table public.sms_opt_outs (
  phone text primary key check (char_length(phone) <= 20),
  created_at timestamptz not null default now()
);

alter table public.sms_opt_outs enable row level security;

-- ── Table privileges ─────────────────────────────────────────────────────────
-- Set explicitly so this works even when the project doesn't grant API access to new tables.
-- RLS still decides which rows a role can touch; these only allow the API to try.
revoke all on public.leads, public.bookings, public.messages, public.sms_opt_outs from anon;
revoke all on public.leads, public.bookings, public.messages, public.sms_opt_outs from authenticated;
grant select, update on public.leads to authenticated;
grant select on public.bookings, public.messages to authenticated;
grant select, insert, update, delete on public.leads, public.bookings, public.messages, public.sms_opt_outs to service_role;
