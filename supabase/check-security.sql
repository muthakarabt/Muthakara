-- Muthakara security check. Read-only: it changes nothing.
-- Paste into Supabase → SQL Editor → New query, press Run, and read the "problem" column.
-- Every row should say "ok". Anything else names what to fix.

with
tables as (
  select c.relname as name, c.relrowsecurity as rls
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
),
anon_rights as (
  select table_name, string_agg(privilege_type, ', ') as rights
  from information_schema.role_table_grants
  where table_schema = 'public' and grantee = 'anon'
  group by table_name
),
open_functions as (
  select p.proname as name
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
    -- signup_open is meant for signed-out visitors: it only answers yes or no
    and p.proname <> 'signup_open'
),
definer_paths as (
  select p.proname as name, coalesce(array_to_string(p.proconfig, ','), '') as config
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.prosecdef
)
select item, problem from (
select 'table ' || name as item,
       case when rls then 'ok' else 'ROW LEVEL SECURITY IS OFF: anyone signed in can read every row' end as problem
from tables
union all
select 'anon rights on ' || table_name, 'SIGNED-OUT VISITORS CAN ' || rights || ': run schema.sql again' from anon_rights
union all
select 'function ' || name, 'SIGNED-OUT VISITORS CAN RUN IT: revoke execute from anon' from open_functions
union all
select 'function ' || name,
       case when config like '%search_path=%' then 'ok' else 'SECURITY DEFINER WITHOUT A FIXED search_path' end
from definer_paths
union all
select 'bucket ' || id,
       case when public then 'BUCKET IS PUBLIC: anyone with a link can see the files'
            when file_size_limit is null then 'NO FILE SIZE LIMIT: run schema.sql again'
            else 'ok' end
from storage.buckets
union all
select 'policy on ' || tablename || ': ' || policyname,
       case when 'anon' = any(roles) or 'public' = any(roles) then 'POLICY ALSO APPLIES TO SIGNED-OUT VISITORS' else 'ok' end
from pg_policies where schemaname in ('public', 'storage')
) as checks
order by problem = 'ok', item;
