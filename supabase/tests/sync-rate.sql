-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: the save rate limit.
-- Every NOTICE should start with "ok". Never run this on the real project.
insert into auth.users values ('00000000-0000-0000-0000-00000000000c') on conflict do nothing;
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000c';
do $$ declare i int; begin
  for i in 1..120 loop perform public.sync_push('[{"kind":"page","uid":"p1","data":{},"updated_at":1}]'); end loop;
  raise notice 'ok: 120 calls in a minute pass';
  begin perform public.sync_push('[]'); raise notice 'FAIL: 121st passed'; exception when sqlstate '53400' then raise notice 'ok: 121st refused'; end;
  begin perform public.sync_push((select jsonb_agg(jsonb_build_object('kind','page','uid','u'||g,'updated_at',1)) from generate_series(1,501) g)); raise notice 'FAIL 501'; exception when sqlstate '54000' then raise notice 'ok: 501 records refused'; end;
  begin perform count(*) from public.sync_rate; raise notice 'FAIL: can read sync_rate'; exception when others then raise notice 'ok: sync_rate hidden'; end;
end $$;
