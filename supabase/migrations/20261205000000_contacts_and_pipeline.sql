-- Simple CRM: customer records (contacts) with notes, and a "quoted" pipeline stage.
--
--   * contacts       one row per customer. Every lead (a job / enquiry) is linked to one, matched
--                    by phone, then email, so a repeat customer's history stays together.
--   * contact_notes  free-text notes staff write on a customer.
--   * leads          gets contact_id, and the stage list gets 'quoted' (New → Contacted → Quoted →
--                    Booked → Done, plus Lost). Nothing existing is renamed or removed.
--
-- Same rules as the starter schema: RLS on, deny by default, staff (public.is_staff()) only.
-- The website server keeps writing leads with the service role key and needs no changes:
-- a trigger links every new lead to its contact.

-- ── Contacts ─────────────────────────────────────────────────────────────────
create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(), -- bumped on edits and on every new lead
  name text check (char_length(name) <= 100),
  email text check (char_length(email) <= 254),
  phone text check (char_length(phone) <= 20), -- E.164
  constraint contacts_has_contact check (email is not null or phone is not null)
);

-- One customer per phone number and per email, so matching is never ambiguous.
create unique index contacts_phone_key on public.contacts (phone) where phone is not null;
create unique index contacts_email_key on public.contacts (lower(email)) where email is not null;
create index contacts_updated_at_idx on public.contacts (updated_at desc);

alter table public.contacts enable row level security;

create policy "Staff can read contacts"
  on public.contacts for select to authenticated
  using ((select public.is_staff()));

create policy "Staff can add contacts"
  on public.contacts for insert to authenticated
  with check ((select public.is_staff()));

create policy "Staff can update contacts"
  on public.contacts for update to authenticated
  using ((select public.is_staff()))
  with check ((select public.is_staff()));

-- ── Notes on a customer ──────────────────────────────────────────────────────
create table public.contact_notes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  contact_id uuid not null references public.contacts (id) on delete cascade,
  lead_id uuid references public.leads (id) on delete set null,
  body text not null check (char_length(body) between 1 and 2000),
  author_email text default (auth.jwt() ->> 'email') check (char_length(author_email) <= 254)
);

create index contact_notes_contact_id_idx on public.contact_notes (contact_id, created_at desc);
create index contact_notes_lead_id_idx on public.contact_notes (lead_id);

alter table public.contact_notes enable row level security;

create policy "Staff can read notes"
  on public.contact_notes for select to authenticated
  using ((select public.is_staff()));

-- A note is always signed by whoever is signed in.
create policy "Staff can add notes"
  on public.contact_notes for insert to authenticated
  with check ((select public.is_staff()) and author_email is not distinct from (select auth.jwt() ->> 'email'));

create policy "Staff can delete notes"
  on public.contact_notes for delete to authenticated
  using ((select public.is_staff()));

-- ── Leads: link to a contact, new 'quoted' stage, staff can add jobs by hand ──
alter table public.leads add column contact_id uuid references public.contacts (id) on delete set null;
create index leads_contact_id_idx on public.leads (contact_id);
create index leads_completed_at_idx on public.leads (completed_at desc);

alter table public.leads drop constraint leads_stage_check;
alter table public.leads add constraint leads_stage_check
  check (stage in ('new', 'contacted', 'quoted', 'booked', 'completed', 'lost'));

create policy "Staff can add leads"
  on public.leads for insert to authenticated
  with check ((select public.is_staff()));

-- ── Matching: find the customer for a phone/email, or create them ────────────
-- Server only (security definer, not callable through the API).
create or replace function public.find_or_create_contact(p_name text, p_email text, p_phone text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  cid uuid;
begin
  if p_email is null and p_phone is null then
    return null;
  end if;

  if p_phone is not null then
    select id into cid from public.contacts where phone = p_phone;
  end if;
  if cid is null and p_email is not null then
    select id into cid from public.contacts where lower(email) = lower(p_email);
  end if;

  if cid is null then
    -- Two leads from the same person can arrive at once; the loser of that race just re-reads.
    insert into public.contacts (name, email, phone)
    values (p_name, p_email, p_phone)
    on conflict do nothing
    returning id into cid;
    if cid is null then
      select id into cid from public.contacts
      where (p_phone is not null and phone = p_phone) or (p_email is not null and lower(email) = lower(p_email))
      limit 1;
    end if;
    return cid;
  end if;

  -- Known customer: fill in anything we didn't have yet (never overwrite what staff typed),
  -- unless that phone/email already belongs to a different customer.
  update public.contacts c set
    name = coalesce(c.name, p_name),
    phone = coalesce(c.phone, case when p_phone is not null and not exists (
      select 1 from public.contacts o where o.phone = p_phone) then p_phone end),
    email = coalesce(c.email, case when p_email is not null and not exists (
      select 1 from public.contacts o where lower(o.email) = lower(p_email)) then p_email end),
    updated_at = now()
  where c.id = cid;
  return cid;
end;
$$;

revoke all on function public.find_or_create_contact(text, text, text) from public, anon, authenticated;
grant execute on function public.find_or_create_contact(text, text, text) to service_role;

create or replace function public.link_lead_to_contact()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.contact_id is null then
    new.contact_id := public.find_or_create_contact(new.name, new.email, new.phone);
  else
    update public.contacts set updated_at = now() where id = new.contact_id;
  end if;
  return new;
end;
$$;

revoke all on function public.link_lead_to_contact() from public, anon, authenticated;

create trigger leads_link_contact
  before insert on public.leads
  for each row execute function public.link_lead_to_contact();

-- When staff fix a customer's name, phone or email, their jobs use the new details too,
-- so every automation texts or emails the right place.
create or replace function public.sync_contact_to_leads()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.leads
  set name = new.name, email = new.email, phone = new.phone
  where contact_id = new.id;
  return new;
end;
$$;

revoke all on function public.sync_contact_to_leads() from public, anon, authenticated;

create trigger contacts_sync_leads
  after update of name, email, phone on public.contacts
  for each row
  when (old.name is distinct from new.name or old.email is distinct from new.email or old.phone is distinct from new.phone)
  execute function public.sync_contact_to_leads();

-- ── Backfill: give every existing lead a contact, oldest first ───────────────
do $$
declare
  r record;
begin
  for r in select id, name, email, phone from public.leads where contact_id is null order by created_at loop
    update public.leads
    set contact_id = public.find_or_create_contact(r.name, r.email, r.phone)
    where id = r.id;
  end loop;
end;
$$;

-- ── Table privileges (RLS still decides which rows) ──────────────────────────
revoke all on public.contacts, public.contact_notes from anon, authenticated;
grant select, insert, update on public.contacts to authenticated;
grant select, insert, delete on public.contact_notes to authenticated;
grant insert on public.leads to authenticated;
grant select, insert, update, delete on public.contacts, public.contact_notes to service_role;
