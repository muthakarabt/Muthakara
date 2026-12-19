-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: free AI uses after
-- "Delete my account". Every NOTICE should start with "ok". Never run this on the real project.
insert into auth.users values
  ('00000000-0000-0000-0000-00000000ad01', 'Same@Example.com'),
  ('00000000-0000-0000-0000-00000000ad09', 'other@example.com')
on conflict do nothing;
set role authenticated;
-- C spends 3 of the 5 free uses, then deletes the account.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad01';
do $$ begin
  perform public.ai_spend_use(); perform public.ai_spend_use(); perform public.ai_spend_use();
  if public.ai_uses_left() = 2 then raise notice 'ok: C has 2 left'; else raise notice 'FAIL C left %', public.ai_uses_left(); end if;
  perform public.delete_my_account();
end $$;
reset role;
do $$ begin
  if (select count(*) from public.ai_allowance_spent) = 1
     and not exists (select 1 from public.ai_allowance_spent where email_hash like '%@%')
  then raise notice 'ok: spent uses kept by email hash, not the email'; else raise notice 'FAIL spent row'; end if;
end $$;
-- The same email signs up again (different letter case): still 2 left, not 5.
insert into auth.users values ('00000000-0000-0000-0000-00000000ad02', 'same@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad02';
do $$ begin
  if (public.ai_access() ->> 'left')::int = 2 then raise notice 'ok: same email gets no refill'; else raise notice 'FAIL refill: %', public.ai_access(); end if;
  if public.ai_spend_use() = 1 then raise notice 'ok: spending continues from there'; else raise notice 'FAIL spend'; end if;
  -- deleting again does not lower what is remembered
  perform public.delete_my_account();
end $$;
reset role;
insert into auth.users values ('00000000-0000-0000-0000-00000000ad03', 'same@example.com');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad03';
do $$ begin
  if public.ai_uses_left() = 1 then raise notice 'ok: second delete keeps the higher count'; else raise notice 'FAIL second delete: %', public.ai_uses_left(); end if;
end $$;
-- Another email is not affected.
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000ad09';
do $$ begin
  if public.ai_uses_left() = 5 then raise notice 'ok: another email still has 5'; else raise notice 'FAIL other email'; end if;
  begin perform count(*) from public.ai_allowance_spent; raise notice 'FAIL: people can read the spent table';
  exception when insufficient_privilege then raise notice 'ok: people cannot read the spent table'; end;
  begin update public.ai_allowance_spent set used = 0; raise notice 'FAIL: people can change the spent table';
  exception when insufficient_privilege then raise notice 'ok: people cannot change the spent table'; end;
  begin perform public.remember_spent_uses('00000000-0000-0000-0000-00000000ad09'); raise notice 'FAIL: people can call remember_spent_uses';
  exception when insufficient_privilege then raise notice 'ok: people cannot call remember_spent_uses'; end;
end $$;
reset role;
