-- Owner text assistant (site.modules.textAssistant): the owner texts the business number to see
-- bookings and leads, reply to a lead, or move an appointment. Anything that changes something is
-- saved here first and only runs after the owner texts back the 4-digit code we sent to their phone.
--
-- Same rules as before: RLS on, deny by default. The server writes with the service role key;
-- signed-in staff (public.is_staff()) can read the history in /admin later. Nobody else can.

create table public.assistant_actions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  code text not null check (code ~ '^[0-9]{4}$'),
  action jsonb not null,
  summary text not null check (char_length(summary) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'done', 'failed', 'cancelled')),
  attempts integer not null default 0 check (attempts >= 0),
  result text check (char_length(result) <= 1000),
  done_at timestamptz
);

create index assistant_actions_status_idx on public.assistant_actions (status, created_at desc);

alter table public.assistant_actions enable row level security;

create policy "Staff can read assistant actions"
  on public.assistant_actions for select to authenticated
  using ((select public.is_staff()));
