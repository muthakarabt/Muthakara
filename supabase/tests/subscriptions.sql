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
  if not (public.ai_access() ->> 'subscribed')::boolean and (public.ai_access() ->> 'left')::int = 5 then raise notice 'ok: B not subscribed, 5 left'; else raise notice 'FAIL B'; end if;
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
set role service_role;
do $$ begin
  perform public.save_subscription('00000000-0000-0000-0000-0000000000ff', 'polar', 'cus_x', 'sub_x', 'active', null, now());
  raise notice 'ok: an unknown account id is skipped without an error';
exception when others then raise notice 'FAIL unknown id: %', sqlerrm; end $$;
reset role;
do $$ begin if not exists (select 1 from public.subscriptions where user_id = '00000000-0000-0000-0000-0000000000ff') then raise notice 'ok: nothing saved for it'; else raise notice 'FAIL saved'; end if; end $$;
