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
-- Records are never removed by hand (a deletion is a record with deleted = true), so
-- signed-in people get no DELETE right either; "delete my account" removes them all.
revoke delete, truncate, references, trigger on public.sync_records from authenticated;

-- Sanity limits so one account cannot fill the database. Each record is one subject,
-- page or setting as text (photos and PDFs live in storage), far below 1 MB.
-- NOT VALID: rows already saved are left alone; only new or changed rows are checked.
alter table public.sync_records drop constraint if exists sync_records_sizes;
alter table public.sync_records add constraint sync_records_sizes check (
  kind in ('setting', 'subject', 'page', 'recall', 'xp', 'study')
  and length(uid) between 1 and 128
  and (data is null or pg_column_size(data) <= 1048576)
) not valid;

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
  -- Keep how many free AI uses this email has spent, so signing up again does not refill them.
  perform public.remember_spent_uses(auth.uid());
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- Photos and PDF pages. Private: each person's files live in a folder named after their id.
-- Only pictures and PDFs, at most 50 MB each, so the bucket cannot hold anything else.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'application/pdf'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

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
-- The count changes only through ai_spend_use below, never by a direct write.
revoke all on public.ai_allowance from anon;
revoke insert, update, delete, truncate, references, trigger on public.ai_allowance from authenticated;

drop policy if exists "own allowance: read" on public.ai_allowance;
create policy "own allowance: read" on public.ai_allowance
  for select to authenticated using (user_id = (select auth.uid()));

-- Free uses already spent by a deleted account, kept by a hash of its email (not the email
-- itself), so deleting the account and signing up again with the same email does not start
-- the free uses over. Nobody can read or change this table; only the functions below use it.
create table if not exists public.ai_allowance_spent (
  email_hash text primary key,
  used integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.ai_allowance_spent enable row level security;
revoke all on public.ai_allowance_spent from public, anon, authenticated;

-- The hash used to remember an email (lower-case, trimmed). Null when there is no email.
create or replace function public.email_key(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(btrim(p_email), '') = '' then null
    else encode(pg_catalog.sha256(convert_to(lower(btrim(p_email)), 'UTF8')), 'hex') end;
$$;

revoke all on function public.email_key(text) from public, anon, authenticated;

-- Before an account is deleted: remembers its spent free uses under its email (never lowers them).
create or replace function public.remember_spent_uses(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  n integer;
begin
  select public.email_key(email) into k from auth.users where id = p_user;
  select used into n from public.ai_allowance where user_id = p_user;
  if k is null or coalesce(n, 0) <= 0 then
    return;
  end if;
  insert into public.ai_allowance_spent (email_hash, used) values (k, n)
  on conflict (email_hash) do update
    set used = greatest(public.ai_allowance_spent.used, excluded.used), updated_at = now();
end;
$$;

revoke all on function public.remember_spent_uses(uuid) from public, anon, authenticated;

-- A new account whose email belonged to a deleted account starts with that account's spent
-- uses. Runs only once per account (when it has no allowance row yet).
create or replace function public.claim_spent_uses()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  n integer;
begin
  if me is null or exists (select 1 from public.ai_allowance where user_id = me) then
    return;
  end if;
  select s.used into n from public.ai_allowance_spent s, auth.users u
    where u.id = me and s.email_hash = public.email_key(u.email);
  if coalesce(n, 0) > 0 then
    insert into public.ai_allowance (user_id, used) values (me, n) on conflict (user_id) do nothing;
  end if;
end;
$$;

revoke all on function public.claim_spent_uses() from public, anon, authenticated;

-- Free uses per account: the first 100 accounts (by email) get 10, everyone after gets 5.
-- A place among the first 100 is kept for good under a hash of the email: deleting an account
-- never frees its place, and the same email signing up again keeps it. Once 100 places are
-- taken, no more are given. Nobody can read or change this table; only the functions below use it.
create or replace function public.ai_early_places() returns integer language sql immutable set search_path = '' as $$ select 100; $$;
create or replace function public.ai_early_uses() returns integer language sql immutable set search_path = '' as $$ select 10; $$;
create or replace function public.ai_normal_uses() returns integer language sql immutable set search_path = '' as $$ select 5; $$;
revoke all on function public.ai_early_places() from public, anon, authenticated;
revoke all on function public.ai_early_uses() from public, anon, authenticated;
revoke all on function public.ai_normal_uses() from public, anon, authenticated;

create table if not exists public.ai_early_place (
  email_hash text primary key,
  place integer not null unique,
  taken_at timestamptz not null default now()
);

alter table public.ai_early_place enable row level security;
revoke all on public.ai_early_place from public, anon, authenticated;

-- Gives this account a place among the first 100 when its email has none and places are left.
create or replace function public.take_early_place(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  k text;
  n integer;
begin
  select public.email_key(email) into k from auth.users where id = p_user;
  if k is null or exists (select 1 from public.ai_early_place where email_hash = k) then
    return;
  end if;
  -- One at a time, so two sign-ups at the same instant never pass 100 together.
  lock table public.ai_early_place in share row exclusive mode;
  select count(*) into n from public.ai_early_place;
  if n < public.ai_early_places() then
    insert into public.ai_early_place (email_hash, place) values (k, n + 1) on conflict (email_hash) do nothing;
  end if;
end;
$$;

revoke all on function public.take_early_place(uuid) from public, anon, authenticated;

-- New accounts take their place when they sign up. A problem here never stops a sign-up.
create or replace function public.on_new_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    perform public.take_early_place(new.id);
  exception when others then
    null;
  end;
  return new;
end;
$$;

revoke all on function public.on_new_account() from public, anon, authenticated;
drop trigger if exists take_early_place on auth.users;
create trigger take_early_place after insert on auth.users
  for each row execute function public.on_new_account();

-- Trial switch (owner's call, 19 Dec): while this returns a number above 0, every account has that
-- many free AI uses (20), counted on their own during the trial in trial_used. When the owner ends
-- the trial he changes it to 0: the counter then starts from zero (used), and the first-100 rule
-- below (10 for the first 100 accounts, 5 after) takes over. Testers get the new limit in full.
alter table public.ai_allowance add column if not exists trial_used integer not null default 0;

create or replace function public.ai_free_trial_uses()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 20;
$$;
revoke all on function public.ai_free_trial_uses() from public, anon;
grant execute on function public.ai_free_trial_uses() to authenticated;

-- Free uses this account has spent in the current period (trial or normal).
create or replace function public.ai_used(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select case when public.ai_free_trial_uses() > 0 then trial_used else used end
    from public.ai_allowance where user_id = p_user), 0);
$$;
revoke all on function public.ai_used(uuid) from public, anon, authenticated;

-- This account's free uses in all: 10 with a place among the first 100, otherwise 5.
-- Accounts made before this rule take their place the first time they ask.
create or replace function public.ai_free_total()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    return public.ai_normal_uses();
  end if;
  -- Everyone still takes a place among the first 100 (in sign-up order), trial or not.
  perform public.take_early_place(me);
  if public.ai_free_trial_uses() > 0 then
    return public.ai_free_trial_uses();
  end if;
  if exists (
    select 1 from public.ai_early_place p, auth.users u
    where u.id = me and p.email_hash = public.email_key(u.email)
  ) then
    return public.ai_early_uses();
  end if;
  return public.ai_normal_uses();
end;
$$;

revoke all on function public.ai_free_total() from public, anon, authenticated;

-- How many free AI uses are left (10 or 5 per account, see ai_free_total).
create or replace function public.ai_uses_left()
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.claim_spent_uses();
  return greatest(0, public.ai_free_total() - public.ai_used((select auth.uid())));
end;
$$;

-- Spends one free AI use and returns how many are left.
create or replace function public.ai_spend_use()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  perform public.claim_spent_uses();
  if public.ai_free_trial_uses() > 0 then
    insert into public.ai_allowance (user_id, trial_used) values (auth.uid(), 1)
    on conflict (user_id) do update set trial_used = public.ai_allowance.trial_used + 1, updated_at = now()
    returning trial_used into n;
  else
    insert into public.ai_allowance (user_id, used) values (auth.uid(), 1)
    on conflict (user_id) do update set used = public.ai_allowance.used + 1, updated_at = now()
    returning used into n;
  end if;
  return greatest(0, public.ai_free_total() - n);
end;
$$;

revoke all on function public.ai_uses_left() from public, anon;
grant execute on function public.ai_uses_left() to authenticated;
revoke all on function public.ai_spend_use() from public, anon;
grant execute on function public.ai_spend_use() to authenticated;

-- Subscriptions. After the free AI uses, AI needs an active subscription.
-- Only the site's payment webhook writes here (with the server-only service key);
-- people can read their own row but never change it, so the app cannot fake one.
-- A subscription outlives a deleted account (the payment service keeps charging until the
-- person cancels there), so the row stays with the account's email, and the same email
-- signing up again gets it back (claim_subscription).
create table if not exists public.subscriptions (
  user_id uuid references auth.users (id) on delete set null,
  provider text not null,
  customer_id text,
  subscription_id text,
  -- active, trialing, past_due, canceled, …: as the payment service reports it.
  status text not null,
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);

-- Earlier versions keyed the table on user_id and deleted the row with the account.
alter table public.subscriptions add column if not exists email text;
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.subscriptions'::regclass
      and (contype = 'p' or (contype = 'f' and confdeltype <> 'n'))
  loop
    execute format('alter table public.subscriptions drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint where conrelid = 'public.subscriptions'::regclass and contype = 'f') then
    alter table public.subscriptions
      add constraint subscriptions_user_id_fkey foreign key (user_id) references auth.users (id) on delete set null;
  end if;
end $$;
alter table public.subscriptions alter column user_id drop not null;
create unique index if not exists subscriptions_one_per_user on public.subscriptions (user_id);
create unique index if not exists subscriptions_by_id on public.subscriptions (subscription_id);
update public.subscriptions s set email = lower(u.email)
  from auth.users u where s.user_id = u.id and s.email is null;
create index if not exists subscriptions_unclaimed on public.subscriptions (lower(email)) where user_id is null;

alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon;
revoke insert, update, delete, truncate, references, trigger on public.subscriptions from authenticated;

drop policy if exists "own subscription: read" on public.subscriptions;
create policy "own subscription: read" on public.subscriptions
  for select to authenticated using (user_id = (select auth.uid()));

-- Gives the signed-in person a subscription left behind by a deleted account with the same
-- (verified) email, when they have none of their own.
create or replace function public.claim_subscription()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
  my_email text;
begin
  if me is null or exists (select 1 from public.subscriptions where user_id = me) then
    return;
  end if;
  select lower(email) into my_email from auth.users where id = me;
  if my_email is null or my_email = '' then
    return;
  end if;
  update public.subscriptions
    set user_id = me
    where subscription_id = (
      select subscription_id from public.subscriptions
      where user_id is null and lower(email) = my_email
      order by (status in ('active', 'trialing')) desc, updated_at desc
      limit 1
    );
end;
$$;

revoke all on function public.claim_subscription() from public, anon, authenticated;

-- Whether the signed-in person may use the AI now: subscribed (paid up, with a day's
-- grace for a late renewal) or with free uses left. The site checks this before every
-- AI call, with the person's own sign-in. It first picks up a subscription left by an
-- earlier account with the same email.
drop function if exists public.ai_access();
create function public.ai_access()
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform public.claim_subscription();
  perform public.claim_spent_uses();
  return jsonb_build_object(
    'subscribed', exists (
      select 1 from public.subscriptions s
      where s.user_id = (select auth.uid())
        and s.status in ('active', 'trialing')
        and (s.current_period_end is null or s.current_period_end > now() - interval '1 day')
    ),
    'left', greatest(0, public.ai_free_total() - public.ai_used((select auth.uid()))),
    'total', public.ai_free_total()
  );
end;
$$;

revoke all on function public.ai_access() from public, anon;
grant execute on function public.ai_access() to authenticated;

-- Called only by the payment webhook (netlify/functions/polar-webhook.mts) with the server-only
-- secret key. Payment events can arrive late or twice, so an older event never overwrites a
-- newer one, and a stale event about an old, ended subscription never ends a newer active one.
-- The account is the checkout's reference id when it is a real account; otherwise the row is
-- kept with the payer's email, for that email's account to claim.
drop function if exists public.save_subscription(uuid, text, text, text, text, timestamptz, timestamptz);
create or replace function public.save_subscription(
  p_user_id uuid,
  p_provider text,
  p_customer_id text,
  p_subscription_id text,
  p_status text,
  p_current_period_end timestamptz,
  p_updated_at timestamptz,
  p_email text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  acct uuid;
  acct_email text;
  cur public.subscriptions;
begin
  select id, lower(email) into acct, acct_email from auth.users where id = p_user_id;

  select * into cur from public.subscriptions where subscription_id = p_subscription_id;
  if found then
    if p_updated_at < cur.updated_at then
      return;
    end if;
    update public.subscriptions
      set provider = p_provider,
          customer_id = coalesce(p_customer_id, customer_id),
          status = p_status,
          current_period_end = p_current_period_end,
          updated_at = p_updated_at,
          email = coalesce(email, acct_email, lower(p_email)),
          user_id = coalesce(
            user_id,
            case when acct is not null and not exists (select 1 from public.subscriptions where user_id = acct) then acct end
          )
      where subscription_id = p_subscription_id;
    return;
  end if;

  if acct is not null then
    select * into cur from public.subscriptions where user_id = acct;
    if found then
      if p_updated_at < cur.updated_at
         or not (p_status in ('active', 'trialing') or cur.status not in ('active', 'trialing')) then
        return;
      end if;
      update public.subscriptions
        set provider = p_provider,
            customer_id = p_customer_id,
            subscription_id = p_subscription_id,
            status = p_status,
            current_period_end = p_current_period_end,
            updated_at = p_updated_at,
            email = acct_email
        where user_id = acct;
      return;
    end if;
  end if;

  insert into public.subscriptions
    (user_id, provider, customer_id, subscription_id, status, current_period_end, updated_at, email)
  values (acct, p_provider, p_customer_id, p_subscription_id, p_status, p_current_period_end, p_updated_at,
          coalesce(acct_email, lower(p_email)));
end;
$$;

revoke all on function public.save_subscription(uuid, text, text, text, text, timestamptz, timestamptz, text) from public, anon, authenticated;
grant execute on function public.save_subscription(uuid, text, text, text, text, timestamptz, timestamptz, text) to service_role;

-- Supabase's optional "automatic RLS" trigger function (rls_auto_enable), when the project has it,
-- is a security definer that signed-out visitors could call through the API. Only the event
-- trigger needs it, and an event trigger runs without these rights, so nobody keeps them.
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke all on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;

-- Closed testing: only the first accounts can be created. 13 = the 3 accounts that already
-- existed + the first 10 testers. People who already have an account keep signing in.
-- To open sign-up again, raise this number (or drop the trigger guard_signup).
create or replace function public.signup_limit()
returns integer
language sql
immutable
set search_path = ''
as $$
  select 13;
$$;
revoke all on function public.signup_limit() from public, anon, authenticated;

-- A yes/no the app asks before it offers sign-up. It shows nothing else about anyone.
create or replace function public.signup_open()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select count(*) from auth.users) < public.signup_limit();
$$;
revoke all on function public.signup_open() from public;
grant execute on function public.signup_open() to anon, authenticated;

-- Refuses a new account once the limit is reached. The lock makes two sign-ups at the same
-- moment take turns, so they cannot both take the last place.
create or replace function public.guard_signup()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(7102026);
  if (select count(*) from auth.users) >= public.signup_limit() then
    raise exception 'signups_closed' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signup() from public, anon, authenticated;

drop trigger if exists guard_signup on auth.users;
create trigger guard_signup before insert on auth.users
  for each row execute function public.guard_signup();
