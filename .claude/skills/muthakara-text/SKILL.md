---
name: muthakara-text
description: How to write user-facing text in Muthakara - Arabic and English in src/lib/i18n.ts, طالب/طالبة forms, light Gulf tone. Use whenever adding or changing any text a student will see.
user-invocable: false
---

# Writing text the student sees

- **Never hard-code** a string in a screen or component. Add a key to both `arabic()` and `english()`
  in `src/lib/i18n.ts`, then read it in screens as `const { s } = useApp();` from `@/lib/app-context`.
  TypeScript fails if the English side is missing a key, so add both together.
- **Gender**: inside `arabic()` use `g('masculine', 'feminine')` for any word that changes
  (أنت/أنتِ، ذاكر/ذاكري، جاهز/جاهزة). English has no gender.
- **Profile**: use `subjectWord` (مادة / موضوع) instead of writing "مادة" directly.
- **Name**: put `{name}` in the template and fill it with `withName(...)`.
- **Tone**: light Gulf colloquial (شوي، وش، خلّك), warm and short, adult enough for university.
  No guilt or pressure ("فاتك..."), encourage instead. English mirrors the same tone.
- **Numbers and dates**: use `formatDate` / `relativeDay`, not hand-built strings.
- **Layout**: the app language can differ from the phone's direction, so don't rely on the system flip.
  Use `useDirection()` from `@/lib/app-context` (`row`, `textAlign`, `writingDirection`, `alignStart`)
  instead of hard-coded `'row'`, `'left'` or `'right'`.
