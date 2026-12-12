import assert from 'node:assert/strict';
import { test } from 'node:test';

import { adminList, currentLimit, isAdmin, parseLimit, setLimit, changeLog } from './daily-limit.ts';
import { hashPassword, tryPassword, verifyPassword, MAX_TRIES, LOCK_MINUTES } from './limit-password.ts';

function memory() {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, set: async (k: string, v: string) => void m.set(k, v) };
}

test('only 20 or 50 are accepted as a limit', () => {
  assert.equal(parseLimit(20), 20);
  assert.equal(parseLimit(50), 50);
  for (const bad of [0, 21, 51, 100, '20', null, undefined, NaN, -1]) assert.equal(parseLimit(bad), null);
});

test('admins come from the variable, case does not matter, empty means nobody', () => {
  assert.deepEqual(adminList(' A@x.com, b@y.com ,'), ['a@x.com', 'b@y.com']);
  assert.equal(isAdmin('B@Y.com', 'a@x.com,b@y.com'), true);
  assert.equal(isAdmin('c@z.com', 'a@x.com,b@y.com'), false);
  assert.equal(isAdmin('', ''), false);
  assert.equal(isAdmin('a@x.com', undefined), false);
});

test('the limit is 20 until changed, and each change is recorded with who and when', async () => {
  const kv = memory();
  assert.equal(await currentLimit(kv), 20);
  const c = await setLimit(50, 'owner', kv, new Date('2026-12-12T10:00:00Z'));
  assert.deepEqual(c, { by: 'owner', at: '2026-12-12T10:00:00.000Z', from: 20, to: 50 });
  assert.equal(await currentLimit(kv), 50);
  await setLimit(20, 'owner', kv);
  assert.equal((await changeLog(kv)).length, 2);
});

test('a broken stored value falls back to 20', async () => {
  const kv = memory();
  await kv.set('daily-limit', '9999');
  assert.equal(await currentLimit(kv), 20);
});

test('the password is checked against its hash, never stored', async () => {
  const h = await hashPassword('correct horse battery');
  assert.ok(!h.includes('correct'));
  assert.equal(await verifyPassword('correct horse battery', h), true);
  assert.equal(await verifyPassword('correct horse batterx', h), false);
  assert.equal(await verifyPassword('', h), false);
  assert.equal(await verifyPassword('x'.repeat(500), h), false);
  assert.equal(await verifyPassword('anything', undefined), false);
  assert.equal(await verifyPassword('anything', 'plain-text'), false);
  assert.notEqual(await hashPassword('same'), await hashPassword('same'));
});

test('with no password set up, nothing can be changed', async () => {
  const r = await tryPassword('whatever', undefined, memory());
  assert.deepEqual(r, { ok: false, reason: 'not_set' });
});

test('five wrong tries lock it, even the right password waits, then it opens again', async () => {
  const kv = memory();
  const h = await hashPassword('right-password-1');
  let fails = 0;
  const t0 = 1_000_000;
  for (let i = 1; i < MAX_TRIES; i++) {
    const r = await tryPassword('wrong', h, kv, t0, () => void fails++);
    assert.deepEqual(r, { ok: false, reason: 'wrong' });
  }
  const last = await tryPassword('wrong', h, kv, t0, () => void fails++);
  assert.equal(last.ok, false);
  assert.equal(fails, MAX_TRIES);
  const during = await tryPassword('right-password-1', h, kv, t0 + 60_000);
  assert.equal(during.ok, false);
  assert.equal((during as { reason: string }).reason, 'locked');
  const after = await tryPassword('right-password-1', h, kv, t0 + LOCK_MINUTES * 60_000 + 1);
  assert.deepEqual(after, { ok: true });
});

test('a right password clears the wrong-try count', async () => {
  const kv = memory();
  const h = await hashPassword('right-password-1');
  for (let i = 0; i < MAX_TRIES - 1; i++) await tryPassword('wrong', h, kv, 5);
  assert.deepEqual(await tryPassword('right-password-1', h, kv, 6), { ok: true });
  for (let i = 0; i < MAX_TRIES - 1; i++) assert.equal((await tryPassword('wrong', h, kv, 7)).ok, false);
  assert.deepEqual(await tryPassword('right-password-1', h, kv, 8), { ok: true });
});
