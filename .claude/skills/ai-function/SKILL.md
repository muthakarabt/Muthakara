---
name: ai-function
description: Add or change a Netlify function in Muthakara that calls Claude, Azure speech or another paid service - sign-in, free-use allowance, rate limits and input size, with the key kept on the server. Use for any new AI or voice feature.
---

# A server function that costs money

Paid services are called only from `netlify/functions/*.mts`. The app never holds a key
(ESLint blocks `@anthropic-ai/sdk` and `@/lib/claude` in `src/`).

## Checklist for the function

1. **Header comment** like `tts.mts`: what it does, the request and response, the cost, every limit
   and every environment variable with its default.
2. **Signed-in only**: `signedIn(req)` from `netlify/lib/auth.ts`; return 401 when null.
3. **Allowance**: `admit(req, kind, spendsFree)` from `netlify/lib/allowance.ts` for anything that
   uses a free use; spend it with `spendFreeUse` only after the call succeeded.
4. **Rate limits**: `burst(req, userId, bucket)` from `netlify/lib/rate-limit.ts`, plus a daily cap
   read from an env var with a safe default (`num('NAME', fallback)`).
5. **Input size**: a maximum for text, image and audio, checked before calling the service.
6. **Model**: only the models in `CLAUDE_MODELS` (`src/lib/claude.ts`), defaulting to `claude-haiku-5-5`
   like the other functions. A bigger model costs more: ask عبدالله first.
7. **Errors**: JSON `{ error }` with `cache-control: no-store`; never echo the key or the raw upstream error.
8. **Tests**: put pure logic in `netlify/lib/*.ts` with a `*.test.ts` next to it.

## In the app

- Call it through `src/lib/cloud-ai.ts` / `cloud-voice.ts` (or a sibling), sending the Supabase token.
- New feature: behind an `EXPO_PUBLIC_*` flag switched on in deploy previews in `netlify.toml`.

## Ask عبدالله first

New limits, a new paid service, a different model, or turning the feature on for everyone.
