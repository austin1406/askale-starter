-- CRM upgrades on top of 20261205000000_contacts_and_pipeline.sql:
--   * contacts.tags, leads.amount_cents (what a job was worth) and contact_stats (jobs, lifetime
--     value, last visit) for every plan
--   * tasks: follow-ups and reminders with a due time, for every plan
--   * messages.contact_id, so the inbox and the customer page find every text and email
--   * quotes: line items that become Stripe invoices (paid upgrade, site.crm.quotes)
-- Same rules as before: RLS on, deny by default, staff (public.is_staff()) only.

-- ── Tags, job amounts ────────────────────────────────────────────────────────
alter table public.contacts
  add column tags text[] not null default '{}'
    check (cardinality(tags) <= 20 and array_to_string(tags, '') !~ '[,]'),
  add column stripe_customer_id text check (char_length(stripe_customer_id) <= 100);
create index contacts_tags_idx on public.contacts using gin (tags);

alter table public.leads
  add column amount_cents integer check (amount_cents between 0 and 100000000);

-- ── Messages know their customer ────────────────────────────────────────────
alter table public.messages add column contact_id uuid references public.contacts (id) on delete set null;
create index messages_contact_id_idx on public.messages (contact_id, created_at desc);

-- Inbound texts are matched on who sent them, outbound on who they went to.
create or replace function public.link_message_to_contact()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  addr text := case when new.direction = 'inbound' then new.from_address else new.to_address end;
begin
  if new.contact_id is null and new.lead_id is not null then
    select contact_id into new.contact_id from public.leads where id = new.lead_id;
  end if;
  if new.contact_id is null and addr is not null then
    select id into new.contact_id from public.contacts
    where phone = addr or lower(email) = lower(addr)
    limit 1;
  end if;
  return new;
end;
$$;

revoke all on function public.link_message_to_contact() from public, anon, authenticated;

create trigger messages_link_contact
  before insert on public.messages
  for each row execute function public.link_message_to_contact();

-- Backfill existing messages.
update public.messages m set contact_id = l.contact_id
from public.leads l
where m.contact_id is null and m.lead_id = l.id;

update public.messages m set contact_id = c.id
from public.contacts c
where m.contact_id is null
  and (c.phone = case when m.direction = 'inbound' then m.from_address else m.to_address end
       or lower(c.email) = lower(case when m.direction = 'inbound' then m.from_address else m.to_address end));

-- ── Tasks (follow-ups and reminders) ─────────────────────────────────────────
create table public.tasks (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  contact_id uuid references public.contacts (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  due_at timestamptz not null,
  done_at timestamptz,
  author_email text default (auth.jwt() ->> 'email') check (char_length(author_email) <= 254)
);

create index tasks_open_due_idx on public.tasks (due_at) where done_at is null;
create index tasks_contact_id_idx on public.tasks (contact_id);

alter table public.tasks enable row level security;

create policy "Staff can read tasks"
  on public.tasks for select to authenticated
  using ((select public.is_staff()));

create policy "Staff can add tasks"
  on public.tasks for insert to authenticated
  with check ((select public.is_staff()) and author_email is not distinct from (select auth.jwt() ->> 'email'));

create policy "Staff can update tasks"
  on public.tasks for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

create policy "Staff can delete tasks"
  on public.tasks for delete to authenticated
  using ((select public.is_staff()));

-- ── Quotes → Stripe invoices ─────────────────────────────────────────────────
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  lead_id uuid not null references public.leads (id) on delete cascade,
  -- [{ "description": text, "quantity": number, "unit_cents": integer }]
  items jsonb not null check (jsonb_typeof(items) = 'array' and jsonb_array_length(items) between 1 and 50),
  tax_cents integer not null default 0 check (tax_cents between 0 and 100000000),
  total_cents integer not null check (total_cents between 0 and 100000000),
  note text check (char_length(note) <= 1000),
  status text not null default 'draft' check (status in ('draft', 'sent', 'invoiced', 'paid', 'void')),
  stripe_invoice_id text unique check (char_length(stripe_invoice_id) <= 100),
  invoice_url text check (char_length(invoice_url) <= 500),
  sent_at timestamptz,
  invoiced_at timestamptz,
  paid_at timestamptz,
  author_email text default (auth.jwt() ->> 'email') check (char_length(author_email) <= 254)
);

create index quotes_contact_id_idx on public.quotes (contact_id, created_at desc);
create index quotes_lead_id_idx on public.quotes (lead_id);
create index quotes_paid_at_idx on public.quotes (paid_at) where paid_at is not null;

alter table public.quotes enable row level security;

create policy "Staff can read quotes"
  on public.quotes for select to authenticated
  using ((select public.is_staff()));

create policy "Staff can add quotes"
  on public.quotes for insert to authenticated
  with check ((select public.is_staff()) and status = 'draft' and stripe_invoice_id is null);

-- Staff can edit drafts, mark sent/paid by hand, or void. Turning a quote into a Stripe invoice
-- (stripe_invoice_id, invoice_url) is done by the server only, with the service role.
create policy "Staff can update quotes"
  on public.quotes for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- ── Per-customer numbers: jobs, lifetime value, last visit ───────────────────
-- security_invoker: the view runs with the reader's rights, so the RLS policies above apply.
create or replace view public.contact_stats
with (security_invoker = true)
as
select
  c.id as contact_id,
  count(l.id)::int as jobs,
  count(l.id) filter (where l.stage = 'completed')::int as jobs_done,
  coalesce(sum(l.amount_cents) filter (where l.stage = 'completed'), 0)::bigint as lifetime_cents,
  greatest(
    max(l.completed_at),
    (select max(b.starts_at) from public.bookings b
     where b.status = 'booked' and b.starts_at <= now()
       and (b.lead_id in (select id from public.leads where contact_id = c.id)
            or (c.email is not null and lower(b.email) = lower(c.email))
            or (c.phone is not null and b.phone = c.phone)))
  ) as last_visit_at
from public.contacts c
left join public.leads l on l.contact_id = c.id
group by c.id;

-- ── Table privileges (RLS still decides which rows) ──────────────────────────
revoke all on public.tasks, public.quotes, public.contact_stats from anon, authenticated;
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert on public.quotes to authenticated;
-- Column list on purpose: staff can't set the Stripe fields (see the policy comment above).
grant update (items, tax_cents, total_cents, note, status, sent_at, paid_at, updated_at) on public.quotes to authenticated;
grant select on public.contact_stats to authenticated;
grant select, insert, update, delete on public.tasks, public.quotes to service_role;
grant select on public.contact_stats to service_role;
