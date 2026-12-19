-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: free AI uses after
-- "Delete my account". Every NOTICE should start with "ok". Never run this on the real project.
-- This test is about the rule after the trial, so, in this local test database only, it turns the
-- trial switch off (0) and lifts the sign-up cap.
create or replace function public.ai_free_trial_uses() returns integer language sql immutable set search_path = '' as $$ select 0; $$;
create or replace function public.signup_limit() returns integer language sql immutable set search_path = '' as $$ select 1000; $$;
insert into auth.users values
  ('00000000-0000-0000-0000-00000000ad01', 'Same@Example.com'),
  ('00000000-0000-0000-0000-00000000ad09', 'other@example.com')
on conflict do nothing;
set role authenticated;
-- C (among the first 100, so 10 free uses) spends 3, then deletes the account.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad01';
do $$ begin
  perform public.ai_spend_use(); perform public.ai_spend_use(); perform public.ai_spend_use();
  if public.ai_uses_left() = 7 then raise notice 'ok: C has 7 left'; else raise notice 'FAIL C left %', public.ai_uses_left(); end if;
  perform public.delete_my_account();
end $$;
reset role;
do $$ begin
  if (select count(*) from public.ai_allowance_spent) = 1
     and not exists (select 1 from public.ai_allowance_spent where email_hash like '%@%')
  then raise notice 'ok: spent uses kept by email hash, not the email'; else raise notice 'FAIL spent row'; end if;
end $$;
-- The same email signs up again (different letter case): still 7 left, not 10.
insert into auth.users values ('00000000-0000-0000-0000-00000000ad02', 'same@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad02';
do $$ begin
  if (public.ai_access() ->> 'left')::int = 7 then raise notice 'ok: same email gets no refill'; else raise notice 'FAIL refill: %', public.ai_access(); end if;
  if public.ai_spend_use() = 6 then raise notice 'ok: spending continues from there'; else raise notice 'FAIL spend'; end if;
  -- deleting again does not lower what is remembered
  perform public.delete_my_account();
end $$;
reset role;
insert into auth.users values ('00000000-0000-0000-0000-00000000ad03', 'same@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad03';
do $$ begin
  if public.ai_uses_left() = 6 then raise notice 'ok: second delete keeps the higher count'; else raise notice 'FAIL second delete: %', public.ai_uses_left(); end if;
end $$;
-- Another email is not affected.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad09';
do $$ begin
  if public.ai_uses_left() = 10 then raise notice 'ok: another email still has all 10'; else raise notice 'FAIL other email'; end if;
  begin perform count(*) from public.ai_allowance_spent; raise notice 'FAIL: people can read the spent table';
  exception when insufficient_privilege then raise notice 'ok: people cannot read the spent table'; end;
  begin update public.ai_allowance_spent set used = 0; raise notice 'FAIL: people can change the spent table';
  exception when insufficient_privilege then raise notice 'ok: people cannot change the spent table'; end;
  begin perform public.remember_spent_uses('00000000-0000-0000-0000-00000000ad09'); raise notice 'FAIL: people can call remember_spent_uses';
  exception when insufficient_privilege then raise notice 'ok: people cannot call remember_spent_uses'; end;
end $$;
reset role;
-- The first 100 places: once taken they stay taken, even when accounts are deleted.
do $$
declare i integer := 0;
begin
  while (select count(*) from public.ai_early_place) < 100 loop
    i := i + 1;
    insert into auth.users values (gen_random_uuid(), 'fill' || i || '@example.com');
  end loop;
  if (select count(*) from public.ai_early_place) = 100 then raise notice 'ok: 100 places taken at sign-up'; else raise notice 'FAIL places'; end if;
end $$;
insert into auth.users values ('00000000-0000-0000-0000-00000000ae01', 'late@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae01';
do $$ begin
  if (public.ai_access() ->> 'total')::int = 5 and public.ai_uses_left() = 5 then raise notice 'ok: account 101 gets 5'; else raise notice 'FAIL late: %', public.ai_access(); end if;
end $$;
-- An early account is deleted: its place is not freed for someone new.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad09';
do $$ begin perform public.delete_my_account(); end $$;
reset role;
insert into auth.users values ('00000000-0000-0000-0000-00000000ae02', 'later@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ae02';
do $$ begin
  if public.ai_uses_left() = 5 then raise notice 'ok: a deleted account does not free a place'; else raise notice 'FAIL freed place'; end if;
end $$;
reset role;
-- ...but the same email coming back keeps its place among the first 100.
insert into auth.users values ('00000000-0000-0000-0000-00000000ad0a', 'other@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad0a';
do $$ begin
  if public.ai_uses_left() = 10 then raise notice 'ok: same email keeps its early place'; else raise notice 'FAIL lost place'; end if;
  begin perform count(*) from public.ai_early_place; raise notice 'FAIL: people can read places';
  exception when insufficient_privilege then raise notice 'ok: people cannot read places'; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from public.ai_early_place) = 100 then raise notice 'ok: still exactly 100 places'; else raise notice 'FAIL count %', (select count(*) from public.ai_early_place); end if;
end $$;
