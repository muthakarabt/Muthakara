# Muthakara (مذاكرة)

A spaced-repetition study app (Expo / React Native, web on Netlify, accounts and sync on Supabase).
The owner is عبدالله. He reads Arabic: write PR descriptions and notes for him in simple Arabic.

@AGENTS.md

## Project rules

- **Every user-facing string** lives in `src/lib/i18n.ts`, in both `arabic()` and `english()`.
  Arabic is light Gulf colloquial and changes for طالب / طالبة. See the `muthakara-text` skill.
- **Keys stay on the server.** Claude and Azure are called only from `netlify/functions/*`.
  The app calls `src/lib/cloud-ai.ts` / `src/lib/claude-helper.ts`. ESLint enforces this; never silence that rule.
- **New features go behind a flag**: an `EXPO_PUBLIC_*` variable switched on under
  `[context.deploy-preview.environment]` in `netlify.toml`. Turning one on for everyone needs عبدالله's go-ahead.
- **Limits and prices are his call.** Do not change free-use counts, AI / voice limits
  (`netlify/lib/allowance.ts`, `rate-limit.ts`, `heavy-use.ts`, `AI_*` defaults) or subscription prices without his explicit OK.
- **Supabase**: `supabase/schema.sql` must stay safe to run more than once; every table has RLS;
  add or update a test in `supabase/tests/`. See the `supabase-change` skill.
- **Private by default**: study content stays on the device. Send text to a service only when the person chose that action.
- **Tests** sit next to the code as `*.test.ts` using `node:test` (run with `npm test`).
- Before saying a task is done, run: `npm test`, `npx expo lint`, `npx tsc --noEmit` (the same three as CI).

## Pull requests

1. Work on a new branch; open the PR as a **draft**. Use the `muthakara-pr` skill.
2. Description in simple Arabic: what changed, how to try it on the deploy preview, screenshots.
3. The three checks must be green.
4. **Merge only when عبدالله asks.** Changes to Supabase or Netlify settings, enabling a flag for everyone,
   or changing a limit also wait for his go-ahead.
