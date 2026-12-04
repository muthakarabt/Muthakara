-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: two accounts, A and B.
-- Every NOTICE should start with "ok". Never run this on the real project.
insert into auth.users values ('00000000-0000-0000-0000-00000000000a'), ('00000000-0000-0000-0000-00000000000b');
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select public.sync_push('[{"kind":"page","uid":"p1","data":{"t":"A secret"},"updated_at":1}]');
select public.ai_spend_use() as a_left;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000b';
select count(*) as b_sees_of_a from public.sync_records;
select count(*) as b_allowance_rows from public.ai_allowance;
select public.ai_uses_left() as b_left;
update public.sync_records set data = '{}' ;  -- 0 rows for B
do $$ begin
  begin insert into public.sync_records (user_id, kind, uid, updated_at) values ('00000000-0000-0000-0000-00000000000a','page','x',1); raise notice 'FAIL: B wrote as A'; exception when others then raise notice 'ok: B cannot write as A (%)', sqlerrm; end;
  begin update public.ai_allowance set used = 0; raise notice 'FAIL'; exception when others then raise notice 'ok: no direct allowance write (%)', sqlerrm; end;
  begin delete from public.sync_records; raise notice 'FAIL delete'; exception when others then raise notice 'ok: no delete (%)', sqlerrm; end;
  begin perform public.sync_push('[{"kind":"evil","uid":"p","data":{},"updated_at":1}]'); raise notice 'FAIL kind'; exception when others then raise notice 'ok: bad kind refused'; end;
end $$;
reset role; set role anon;
do $$ begin begin perform public.ai_uses_left(); raise notice 'FAIL anon fn'; exception when others then raise notice 'ok: anon cannot run (%)', sqlerrm; end;
begin perform count(*) from public.sync_records; raise notice 'FAIL anon read'; exception when others then raise notice 'ok: anon cannot read'; end; end $$;
