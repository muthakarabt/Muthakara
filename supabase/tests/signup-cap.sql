-- Test only, on a local PostgreSQL after stub-supabase.sql and schema.sql: closed testing.
-- New accounts are refused once public.signup_limit() accounts exist; existing ones are untouched.
-- Every NOTICE should start with "ok". Never run this on the real project.
do $$
declare
  i integer := 0;
  closed boolean := false;
  victim uuid;
  first_id uuid;
  last_id uuid;
begin
  if public.signup_open() then raise notice 'ok: sign-up is open while under the limit';
    else raise notice 'FAIL: closed too early'; end if;
  -- fill every place; the first refused account must be refused with signups_closed
  loop
    begin
      insert into auth.users (id) values (gen_random_uuid()) returning id into last_id;
      i := i + 1;
      if first_id is null then first_id := last_id; end if;
    exception when others then
      closed := (sqlerrm = 'signups_closed');
      exit;
    end;
    exit when i > 200;
  end loop;
  if closed and (select count(*) from auth.users) = public.signup_limit()
    then raise notice 'ok: the account after the limit is refused (signups_closed)';
    else raise notice 'FAIL: limit not enforced (count %)', (select count(*) from auth.users); end if;
  if not public.signup_open() then raise notice 'ok: signup_open says no at the limit';
    else raise notice 'FAIL: signup_open still yes'; end if;
  -- existing accounts are not touched and their free uses still work
  victim := first_id;
  perform set_config('request.jwt.claim.sub', victim::text, true);
  set local role authenticated;
  if public.ai_uses_left() = public.ai_free_trial_uses() then raise notice 'ok: an existing account still has its free uses';
    else raise notice 'FAIL: existing account affected'; end if;
  reset role;
  -- a deleted account frees one place
  delete from auth.users where id = victim;
  if public.signup_open() then raise notice 'ok: a deleted account frees a place';
    else raise notice 'FAIL: place not freed'; end if;
end $$;
-- signed-out visitors may ask the yes/no, and nothing more
set role anon;
do $$ begin
  begin perform public.signup_open(); raise notice 'ok: anon can ask if sign-up is open';
  exception when others then raise notice 'FAIL: anon cannot ask (%)', sqlerrm; end;
  begin perform public.signup_limit(); raise notice 'FAIL: anon read signup_limit';
  exception when others then raise notice 'ok: anon cannot read the limit itself'; end;
  begin perform public.guard_signup(); raise notice 'FAIL: anon ran guard_signup';
  exception when others then raise notice 'ok: anon cannot run the trigger function'; end;
end $$;
reset role;
-- the free uses are one number (a new account takes the place that was freed)
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f1');
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', false);
set role authenticated;
do $$
declare i integer; left_now integer;
begin
  for i in 1..public.ai_free_trial_uses() loop left_now := public.ai_spend_use(); end loop;
  if left_now = 0 and public.ai_uses_left() = 0 then raise notice 'ok: all free uses spent, none left';
    else raise notice 'FAIL: free uses (%)', left_now; end if;
end $$;
