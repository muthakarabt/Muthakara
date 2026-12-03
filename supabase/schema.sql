-- Muthakara cloud backup and sync.
-- Paste this whole file into Supabase → SQL Editor → New query, then press Run.
-- It is safe to run more than once.

-- Every synced row (subject, page, setting, xp entry, study day) is one record.
-- The app keeps working offline from its own on-device database and swaps
-- changed records with this table when it is online.
create table if not exists public.sync_records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  kind text not null,
  uid text not null,
  data jsonb,
  -- When the change was made on the device (ms). The newer change wins.
  updated_at bigint not null,
  deleted boolean not null default false,
  -- When the server received it; devices ask for everything after their last pull.
  server_ts timestamptz not null default clock_timestamp(),
  primary key (user_id, kind, uid)
);

create index if not exists sync_records_pull on public.sync_records (user_id, server_ts);

-- Each person can only ever read or change their own records.
alter table public.sync_records enable row level security;

drop policy if exists "own records: read" on public.sync_records;
create policy "own records: read" on public.sync_records
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "own records: add" on public.sync_records;
create policy "own records: add" on public.sync_records
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "own records: change" on public.sync_records;
create policy "own records: change" on public.sync_records
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.sync_records from anon;

-- Rate limit for saving: at most 500 records in one call and 120 calls a minute per
-- account. The app sends 200 at a time every few minutes, so only a script runs into it.
create table if not exists public.sync_rate (
  user_id uuid primary key references auth.users (id) on delete cascade,
  window_start timestamptz not null default now(),
  calls integer not null default 0
);
alter table public.sync_rate enable row level security;
revoke all on public.sync_rate from anon, authenticated;

create or replace function public.sync_rate_take(n integer) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  c integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  if n > 500 then
    raise exception 'too many records in one call' using errcode = '54000';
  end if;
  insert into public.sync_rate as r (user_id, window_start, calls) values (auth.uid(), now(), 1)
  on conflict (user_id) do update
    set calls = case when r.window_start < now() - interval '1 minute' then 1 else r.calls + 1 end,
        window_start = case when r.window_start < now() - interval '1 minute' then now() else r.window_start end
  returning calls into c;
  if c > 120 then
    raise exception 'rate limited' using errcode = '53400';
  end if;
end;
$$;

revoke all on function public.sync_rate_take(integer) from public, anon;
grant execute on function public.sync_rate_take(integer) to authenticated;

-- Saves a batch of changes. A record is only replaced by a newer change, so an
-- old device coming back online cannot overwrite newer work.
create or replace function public.sync_push(records jsonb) returns void
language sql
security invoker
set search_path = ''
as $$
  select public.sync_rate_take(jsonb_array_length(records));
  insert into public.sync_records (user_id, kind, uid, data, updated_at, deleted)
  select (select auth.uid()), r.kind, r.uid, r.data, r.updated_at, coalesce(r.deleted, false)
  from jsonb_to_recordset(records) as r(kind text, uid text, data jsonb, updated_at bigint, deleted boolean)
  on conflict (user_id, kind, uid) do update
    set data = excluded.data,
        updated_at = excluded.updated_at,
        deleted = excluded.deleted,
        server_ts = clock_timestamp()
    where public.sync_records.updated_at < excluded.updated_at;
$$;

revoke all on function public.sync_push(jsonb) from public, anon;
grant execute on function public.sync_push(jsonb) to authenticated;

-- "Delete my account": removes the person and, through the foreign key, all their records.
-- (The app deletes their photos from storage first.)
create or replace function public.delete_my_account() returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Photos and PDF pages. Private: each person's files live in a folder named after their id.
insert into storage.buckets (id, name, public)
values ('media', 'media', false)
on conflict (id) do nothing;

drop policy if exists "own media: read" on storage.objects;
create policy "own media: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own media: add" on storage.objects;
create policy "own media: add" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own media: change" on storage.objects;
create policy "own media: change" on storage.objects
  for update to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists "own media: remove" on storage.objects;
create policy "own media: remove" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Free AI allowance: every account gets a few AI uses (reading a photo, organising a
-- text, writing questions). The site's functions check and spend them with the
-- person's own sign-in, so no secret server key is needed. People can read their
-- own count but never change it themselves.
create table if not exists public.ai_allowance (
  user_id uuid primary key references auth.users (id) on delete cascade,
  used integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.ai_allowance enable row level security;

drop policy if exists "own allowance: read" on public.ai_allowance;
create policy "own allowance: read" on public.ai_allowance
  for select to authenticated using (user_id = (select auth.uid()));

-- How many free AI uses are left (5 per account).
create or replace function public.ai_uses_left()
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select greatest(0, 5 - coalesce((select used from public.ai_allowance where user_id = auth.uid()), 0));
$$;

-- Spends one free AI use and returns how many are left.
create or replace function public.ai_spend_use()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  insert into public.ai_allowance (user_id, used) values (auth.uid(), 1)
  on conflict (user_id) do update set used = public.ai_allowance.used + 1, updated_at = now()
  returning used into n;
  return greatest(0, 5 - n);
end;
$$;

revoke all on function public.ai_uses_left() from public, anon;
grant execute on function public.ai_uses_left() to authenticated;
revoke all on function public.ai_spend_use() from public, anon;
grant execute on function public.ai_spend_use() to authenticated;

-- Subscriptions. After the 5 free AI uses, AI needs an active subscription.
-- Only the site's payment webhook writes here (with the server-only service key);
-- people can read their own row but never change it, so the app cannot fake one.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  provider text not null,
  customer_id text,
  subscription_id text,
  -- active, trialing, past_due, canceled, …: as the payment service reports it.
  status text not null,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon;
revoke insert, update, delete, truncate, references, trigger on public.subscriptions from authenticated;

drop policy if exists "own subscription: read" on public.subscriptions;
create policy "own subscription: read" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- Whether the signed-in person may use the AI now: subscribed (paid up, with a day's
-- grace for a late renewal) or with free uses left. The site checks this before every
-- AI call, with the person's own sign-in.
create or replace function public.ai_access()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'subscribed', exists (
      select 1 from public.subscriptions s
      where s.user_id = (select auth.uid())
        and s.status in ('active', 'trialing')
        and (s.current_period_end is null or s.current_period_end > now() - interval '1 day')
    ),
    'left', greatest(0, 5 - coalesce((select used from public.ai_allowance where user_id = (select auth.uid())), 0))
  );
$$;

revoke all on function public.ai_access() from public, anon;
grant execute on function public.ai_access() to authenticated;
