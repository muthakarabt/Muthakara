import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clientIp, retryAfter, slide } from './rate-limit.ts';

test('requests fit until the limit, then are refused', () => {
  let times: number[] = [];
  for (let i = 0; i < 3; i++) {
    const r = slide(times, 1000 + i, 3);
    assert.equal(r.ok, true);
    times = r.times;
  }
  const refused = slide(times, 1004, 3);
  assert.equal(refused.ok, false);
  assert.equal(refused.times.length, 3, 'a refused request is not recorded');
});

test('old requests leave the window', () => {
  const r = slide([0, 1, 2], 60_500, 3);
  assert.equal(r.ok, true);
  assert.deepEqual(r.times, [60_500]);
});

test('bad stored data is treated as no history', () => {
  assert.deepEqual(slide('junk', 5, 2), { ok: true, times: [5] });
  assert.deepEqual(slide([null, 'x', 4], 5, 2), { ok: true, times: [4, 5] });
});

test('future times (clock skew) are ignored', () => {
  assert.deepEqual(slide([99_999], 5, 1), { ok: true, times: [5] });
});

test('retry after counts down to when the oldest request leaves', () => {
  assert.equal(retryAfter([10_000], 40_000), 30);
  assert.equal(retryAfter([], 0), 1);
  assert.equal(retryAfter([0], 59_999), 1);
});

test('client address is cleaned', () => {
  const req = new Request('https://x.test', { headers: { 'x-nf-client-connection-ip': '1.2.3.4/../x' } });
  assert.equal(clientIp(req), '1.2.3.4..x');
  assert.equal(clientIp(new Request('https://x.test')), 'unknown');
});
