import assert from 'node:assert/strict';
import { test } from 'node:test';

import { bearer, looksLikeJwt, signedIn } from './auth.ts';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln';
const ID = '0b6f3d4e-1a2b-4c5d-8e9f-001122334455';
const req = (auth?: string) => new Request('https://x.test/', { headers: auth ? { authorization: auth } : {} });
const answer = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;

test('bearer reads the token', () => {
  assert.equal(bearer(req(`Bearer ${JWT}`)), JWT);
  assert.equal(bearer(req()), '');
});

test('only JWT-shaped tokens are checked', () => {
  assert.equal(looksLikeJwt(JWT), true);
  assert.equal(looksLikeJwt('abc'), false);
  assert.equal(looksLikeJwt('a.b.c d'), false);
});

test('no token, no caller, and Supabase is not asked', async () => {
  let asked = false;
  const f = (async () => {
    asked = true;
    return new Response('{}');
  }) as typeof fetch;
  assert.equal(await signedIn(req(), f), null);
  assert.equal(asked, false);
});

test('a token Supabase refuses is no caller', async () => {
  assert.equal(await signedIn(req(`Bearer ${JWT}`), answer(401, { msg: 'bad jwt' })), null);
});

test('anonymous sessions are not accounts', async () => {
  assert.equal(await signedIn(req(`Bearer ${JWT}`), answer(200, { id: ID, is_anonymous: true })), null);
});

test('a valid sign-in gives the account', async () => {
  const caller = await signedIn(req(`Bearer ${JWT}`), answer(200, { id: ID, email: 'A@B.com' }));
  assert.deepEqual(caller, { userId: ID, email: 'a@b.com', token: JWT });
});

test('network failure is no caller', async () => {
  const f = (async () => {
    throw new Error('down');
  }) as typeof fetch;
  assert.equal(await signedIn(req(`Bearer ${JWT}`), f), null);
});
