-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: the trial tier.
-- 5 free AI uses for everyone; 20 for an account whose subscription is "trialing", kept apart.
-- Every NOTICE should start with "ok". Never run this on the real project.
insert into auth.users values
  ('00000000-0000-0000-0000-0000000000c1'),  -- C: trial user
  ('00000000-0000-0000-0000-0000000000d1'),  -- D: free user, later starts a trial
  ('00000000-0000-0000-0000-0000000000e1')   -- E: another account
on conflict do nothing;
-- the payment webhook (database owner here) records C as trialing
insert into public.subscriptions (user_id, provider, status, current_period_end)
values ('00000000-0000-0000-0000-0000000000c1', 'test', 'trialing', now() + interval '30 days');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
do $$
declare i integer; left_now integer; a jsonb;
begin
  a := public.ai_access();
  if (a ->> 'trialing')::boolean and not (a ->> 'subscribed')::boolean and (a ->> 'left')::int = 20
    then raise notice 'ok: trial user has 20 left, trialing, not counted as subscribed';
    else raise notice 'FAIL trial start: %', a; end if;
  for i in 1..20 loop left_now := public.ai_spend_use(); end loop;
  if left_now = 0 and public.ai_uses_left() = 0 then raise notice 'ok: 20 trial uses spent, 0 left';
    else raise notice 'FAIL trial end: %', left_now; end if;
  left_now := public.ai_spend_use();
  if left_now = 0 and public.ai_uses_left() = 0 then raise notice 'ok: counter stays at 0 after the 20th';
    else raise notice 'FAIL past 20: %', left_now; end if;
end $$;

-- D: a free account spends its 5, then a trial starts: the trial gives a fresh 20.
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$
declare i integer; left_now integer;
begin
  if public.ai_uses_left() = 5 then raise notice 'ok: free account starts with 5'; else raise notice 'FAIL free start'; end if;
  for i in 1..5 loop left_now := public.ai_spend_use(); end loop;
  if left_now = 0 and public.ai_uses_left() = 0 then raise notice 'ok: 5 free uses spent'; else raise notice 'FAIL free end: %', left_now; end if;
  begin
    insert into public.subscriptions (user_id, provider, status) values ('00000000-0000-0000-0000-0000000000d1', 'x', 'trialing');
    raise notice 'FAIL: D made itself a trial user';
  exception when others then raise notice 'ok: nobody can make themselves a trial user'; end;
end $$;
reset role;
insert into public.subscriptions (user_id, provider, status, current_period_end)
values ('00000000-0000-0000-0000-0000000000d1', 'test', 'trialing', now() + interval '30 days');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$
declare spent integer;
begin
  if public.ai_uses_left() = 20 then raise notice 'ok: trial gives 20 on top of the spent 5';
    else raise notice 'FAIL trial after free: %', public.ai_uses_left(); end if;
  spent := public.ai_spend_use();
  if spent = 19 and public.ai_uses_left() = 19 then raise notice 'ok: trial spend counts from 20';
    else raise notice 'FAIL trial spend: %', spent; end if;
end $$;
-- the trial ends and the subscription turns active: back to the 5-use pool (all spent) until paying counts
reset role;
update public.subscriptions set status = 'canceled' where user_id = '00000000-0000-0000-0000-0000000000d1';
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000d1';
do $$ begin
  if public.ai_uses_left() = 0 and not (public.ai_access() ->> 'trialing')::boolean
    then raise notice 'ok: after the trial the free 5 are still spent, no 20 pool'; else raise notice 'FAIL after trial'; end if;
end $$;

-- E: sees nothing of C or D, and cannot write the counts
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000e1';
do $$ begin
  if (select count(*) from public.ai_allowance) = 0 then raise notice 'ok: E sees no one else''s allowance'; else raise notice 'FAIL E sees others'; end if;
  if public.ai_uses_left() = 5 and not (public.ai_access() ->> 'trialing')::boolean then raise notice 'ok: E is a plain free account with 5'; else raise notice 'FAIL E'; end if;
  begin update public.ai_allowance set trial_used = 0; raise notice 'FAIL: direct write to trial_used'; exception when others then raise notice 'ok: no direct write to trial_used'; end;
end $$;
set role anon;
do $$ begin begin perform public.ai_trialing(); raise notice 'FAIL anon ai_trialing'; exception when others then raise notice 'ok: anon cannot run ai_trialing'; end; end $$;
