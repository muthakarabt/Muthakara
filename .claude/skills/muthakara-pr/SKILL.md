---
name: muthakara-pr
description: Open a Muthakara pull request the way عبدالله reviews them - checks green, Arabic description, screenshots, draft, never merged without his request. Use whenever work on this repo is ready for a PR.
---

# Muthakara pull request

## Steps

1. **Branch.** Work on a new branch from `main` (never commit to `main`).
2. **Checks.** Run the same three as CI and fix anything red:
   ```bash
   npm test
   npx expo lint
   npx tsc --noEmit
   ```
3. **Screenshots.** For any screen change, run the web app (`npx expo start --web`) and take
   screenshots of the new or changed screens, in Arabic first; add English or dark mode when they changed too.
4. **Open as a draft.** Title in English, short. Description in **simple Arabic**, these sections:
   - **وش تغيّر** - two to five lines, in the student's words, not code names.
   - **كيف تجرّبه** - steps on the deploy preview link (Netlify builds one for every PR).
   - **صور** - the screenshots.
   - **يحتاج قرارك** - only if something waits on عبدالله (a limit, a price, a Supabase or Netlify setting, turning a flag on for everyone).
5. **Wait for the checks** on GitHub. Fix failures on the same branch.
6. **Mark ready** when the checks are green and nothing in "يحتاج قرارك" is open.

## Never

- Merge without عبدالله asking for that merge.
- Skip, delete or weaken a test, or add `eslint-disable` / `@ts-ignore`, to get green.
- Change a limit, price or flag default in the same PR as an unrelated change.
