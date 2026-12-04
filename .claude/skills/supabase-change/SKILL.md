---
name: supabase-change
description: Change Muthakara's Supabase database safely - schema.sql stays re-runnable, every table has RLS, and a test proves one account cannot see another's data. Use for any new table, column, policy or SQL function.
---

# Changing the Supabase database

All database setup lives in `supabase/schema.sql`. عبدالله runs it by pasting the whole file into
Supabase → SQL Editor and pressing Run, so it must work on a fresh project **and** on one that already has it.

## Steps

1. **Edit `supabase/schema.sql` only** (no separate migration files).
   - Use `create table if not exists`, `add column if not exists`, `create or replace function`,
     `drop policy if exists ...` before `create policy ...`.
   - Never `drop table` or delete data. If something must go away, ask عبدالله first.
2. **Row level security** on every new table: `alter table ... enable row level security;`
   and policies that limit rows to `auth.uid()`. Counters, allowances and subscriptions are
   written only by `security definer` functions or the server key, never directly by the user.
3. **SQL functions**: `security definer` with `set search_path = public`, and check `auth.uid()` inside.
4. **Test** in `supabase/tests/` (copy the style of `isolation.sql`: two accounts A and B, every
   NOTICE starts with `ok`). Run on a local PostgreSQL after `stub-supabase.sql` and `schema.sql`, never on the real project.
5. **`supabase/check-security.sql`**: if you add a table, make sure this check covers it. After عبدالله runs
   the new schema, it should return no rows.
6. **PR note** (in Arabic): tell عبدالله to paste and Run `schema.sql`, then `check-security.sql`, and in what order relative to deploying the code.

## Red flags

- A table without RLS, or a policy using `true`.
- The app writing to an allowance or subscription table.
- A step that only works the first time the file is run.
