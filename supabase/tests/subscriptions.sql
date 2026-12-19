-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: subscriptions.
-- Every NOTICE should start with "ok". Never run this on the real project.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b') on conflict do nothing;
-- the webhook (as the database owner here) records A as subscribed
insert into public.subscriptions (user_id, provider, status, current_period_end) values ('00000000-0000-0000-0000-00000000000a', 'test', 'active', now() + interval '30 days');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin
  if (public.ai_access() ->> 'subscribed')::boolean then raise notice 'ok: A is subscribed'; else raise notice 'FAIL A'; end if;
  begin update public.subscriptions set status = 'active'; raise notice 'FAIL: A changed own row'; exception when others then raise notice 'ok: A cannot change subscription'; end;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  if not (public.ai_access() ->> 'subscribed')::boolean and (public.ai_access() ->> 'left')::int = public.ai_free_trial_uses() then raise notice 'ok: B not subscribed, free uses left'; else raise notice 'FAIL B'; end if;
  if (select count(*) from public.subscriptions) = 0 then raise notice 'ok: B cannot see A'; else raise notice 'FAIL B sees A'; end if;
  begin insert into public.subscriptions (user_id, provider, status) values ('00000000-0000-0000-0000-00000000000b', 'x', 'active'); raise notice 'FAIL: B made itself subscribed'; exception when others then raise notice 'ok: B cannot subscribe itself'; end;
end $$;
reset role;
update public.subscriptions set current_period_end = now() - interval '2 days';
set role authenticated; set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
do $$ begin if not (public.ai_access() ->> 'subscribed')::boolean then raise notice 'ok: lapsed subscription ends'; else raise notice 'FAIL lapsed'; end if; end $$;
-- save_subscription: only the server's secret key may call it; late or repeated events never undo newer ones.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
do $$ begin
  begin perform public.save_subscription('00000000-0000-0000-0000-00000000000b', 'x', null, 'sub_x', 'active', null, now()); raise notice 'FAIL: signed-in person saved a subscription';
  exception when insufficient_privilege then raise notice 'ok: people cannot call save_subscription'; end;
end $$;
reset role;
set role service_role;
do $$
declare b uuid := '00000000-0000-0000-0000-00000000000b';
begin
  perform public.save_subscription(b, 'polar', 'cus_1', 'sub_1', 'active', now() + interval '30 days', '2026-12-01 10:00+00');
  perform public.save_subscription(b, 'polar', 'cus_1', 'sub_1', 'incomplete', null, '2026-12-01 09:00+00');
  if (select status from public.subscriptions where user_id = b) = 'active' then raise notice 'ok: an older event does not overwrite a newer one'; else raise notice 'FAIL older event won'; end if;
  perform public.save_subscription(b, 'polar', 'cus_1', 'sub_1', 'canceled', now() - interval '3 days', '2026-12-02 10:00+00');
  if (select status from public.subscriptions where user_id = b) = 'canceled' then raise notice 'ok: a newer event updates the row'; else raise notice 'FAIL newer event ignored'; end if;
  perform public.save_subscription(b, 'polar', 'cus_1', 'sub_2', 'active', now() + interval '30 days', '2026-12-03 10:00+00');
  perform public.save_subscription(b, 'polar', 'cus_1', 'sub_1', 'canceled', null, '2026-12-04 10:00+00');
  if (select subscription_id from public.subscriptions where user_id = b) = 'sub_2' then raise notice 'ok: an old subscription ending does not end the new one'; else raise notice 'FAIL old sub ended new one'; end if;
end $$;
reset role;
-- A subscription outlives a deleted account and returns to the same email.
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000000c1', 'Sara@Example.com');
set role service_role;
do $$ begin
  perform public.save_subscription('00000000-0000-0000-0000-0000000000c1', 'polar', 'cus_s', 'sub_s', 'active', now() + interval '20 days', '2026-12-04 10:00+00', 'sara@example.com');
end $$;
reset role;
delete from auth.users where id = '00000000-0000-0000-0000-0000000000c1';
do $$ begin
  if (select user_id is null and email = 'sara@example.com' and status = 'active' from public.subscriptions where subscription_id = 'sub_s')
  then raise notice 'ok: the subscription stays after the account is deleted'; else raise notice 'FAIL kept'; end if;
end $$;
-- renewal while no account holds it
set role service_role;
do $$ begin perform public.save_subscription('00000000-0000-0000-0000-0000000000c1', 'polar', 'cus_s', 'sub_s', 'active', now() + interval '50 days', '2026-12-05 10:00+00', 'sara@example.com'); end $$;
reset role;
insert into auth.users values ('00000000-0000-0000-0000-0000000000c2', 'sara@example.com'), ('00000000-0000-0000-0000-0000000000c3', 'other@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
do $$ begin
  if not (public.ai_access() ->> 'subscribed')::boolean then raise notice 'ok: another email does not get it'; else raise notice 'FAIL other email'; end if;
end $$;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
do $$ begin
  if (public.ai_access() ->> 'subscribed')::boolean then raise notice 'ok: the same email signing up again gets it back'; else raise notice 'FAIL not claimed'; end if;
  if (select count(*) from public.subscriptions) = 1 then raise notice 'ok: and can read it'; else raise notice 'FAIL read'; end if;
end $$;
reset role;
-- a made-up account id in the checkout link: kept for the payer's email, no error
set role service_role;
do $$ begin
  perform public.save_subscription('00000000-0000-0000-0000-0000000000ff', 'polar', 'cus_x', 'sub_x', 'active', null, now(), 'new@example.com');
  raise notice 'ok: an unknown account id does not fail';
exception when others then raise notice 'FAIL unknown id: %', sqlerrm; end $$;
reset role;
do $$ begin if (select user_id is null and email = 'new@example.com' from public.subscriptions where subscription_id = 'sub_x') then raise notice 'ok: kept for that email'; else raise notice 'FAIL unknown id row'; end if; end $$;
