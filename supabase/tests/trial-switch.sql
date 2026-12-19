-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: the trial switch
-- (ai_free_trial_uses). While it is on, every account has 20 free uses, counted on their own. When it
-- is turned off (0), the counter starts from zero and the first-100 rule takes over (10, then 5).
-- Every NOTICE should start with "ok". Never run this on the real project.
create or replace function public.signup_limit() returns integer language sql immutable set search_path = '' as $$ select 1000; $$;
insert into auth.users values ('00000000-0000-0000-0000-0000000000c1', 'tester@example.com') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  if (public.ai_access() ->> 'total')::int = 20 and public.ai_uses_left() = 20 then raise notice 'ok: during the trial a tester has 20';
  else raise notice 'FAIL trial total'; end if;
  perform public.ai_spend_use(); perform public.ai_spend_use(); perform public.ai_spend_use();
  perform public.ai_spend_use(); perform public.ai_spend_use();
  if public.ai_uses_left() = 15 then raise notice 'ok: 5 spent in the trial, 15 left'; else raise notice 'FAIL spent %', public.ai_uses_left(); end if;
end $$;
reset role;
-- 100 more accounts sign up while the trial is still on.
insert into auth.users select ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'u' || g || '@example.com'
  from generate_series(1000, 1099) g;
-- The owner ends the trial.
create or replace function public.ai_free_trial_uses() returns integer language sql immutable set search_path = '' as $$ select 0; $$;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  if public.ai_uses_left() = 10 and (public.ai_access() ->> 'total')::int = 10
  then raise notice 'ok: after the trial the tester (among the first 100) gets the full 10, counter restarted';
  else raise notice 'FAIL after trial %', public.ai_access(); end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000001099';
do $$ begin
  if (public.ai_access() ->> 'total')::int = 5 and public.ai_uses_left() = 5
  then raise notice 'ok: an account after the first 100 gets 5';
  else raise notice 'FAIL late account %', public.ai_access(); end if;
end $$;
reset role;
