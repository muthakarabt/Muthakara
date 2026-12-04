-- Muthakara: signs of fake accounts. Read-only: it changes nothing.
-- Paste into Supabase → SQL Editor → New query, press Run.
-- (The site's own signs of abuse, such as fast repeated AI calls, are on the usage page:
--  /.netlify/functions/ai?token=YOUR_ADMIN_TOKEN)

-- 1. Internet addresses that created 3 or more accounts in the last 7 days.
--    Uses Supabase's auth audit log; if it says the table is empty, look in
--    Supabase → Logs → Auth for "user_signedup" instead.
select ip_address,
       count(*) as accounts_created,
       min(created_at) as first,
       max(created_at) as last
from auth.audit_log_entries
where payload ->> 'action' = 'user_signedup'
  and created_at > now() - interval '7 days'
group by ip_address
having count(*) >= 3
order by accounts_created desc;

-- 2. Sign-ups per hour over the last 2 days: a sudden jump is a bot wave.
select date_trunc('hour', created_at) as hour, count(*) as new_accounts
from auth.users
where created_at > now() - interval '2 days'
group by 1
order by 1 desc;

-- 3. New accounts (last 7 days) that used up all 5 free AI uses within an hour of signing up.
select u.id, u.email, u.created_at, a.used, a.updated_at
from auth.users u
join public.ai_allowance a on a.user_id = u.id
where u.created_at > now() - interval '7 days'
  and a.used >= 5
  and a.updated_at < u.created_at + interval '1 hour'
order by u.created_at desc;
