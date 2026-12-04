import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';

import { subscriptionRow, verify } from './polar.ts';

const NOW = 1_800_000_000;
const RAW = Buffer.from('a-test-key-that-is-not-real-0123');
const SECRET = `whsec_${RAW.toString('base64')}`;
const sign = (key: Buffer | string, id: string, ts: number, body: string) =>
  `v1,${createHmac('sha256', key).update(`${id}.${ts}.${body}`).digest('base64')}`;
const BODY = '{"type":"subscription.active"}';

test('a correctly signed webhook passes', async () => {
  assert.equal(await verify(BODY, { id: 'msg_1', timestamp: String(NOW), signature: sign(RAW, 'msg_1', NOW, BODY) }, SECRET, NOW), 'ok');
});

test('older secrets used as plain text also pass', async () => {
  assert.equal(await verify(BODY, { id: 'msg_1', timestamp: String(NOW), signature: sign(SECRET, 'msg_1', NOW, BODY) }, SECRET, NOW), 'ok');
});

test('one good signature among several is enough', async () => {
  const sig = `v1,AAAA ${sign(RAW, 'msg_1', NOW, BODY)}`;
  assert.equal(await verify(BODY, { id: 'msg_1', timestamp: String(NOW), signature: sig }, SECRET, NOW), 'ok');
});

test('a changed body, id, or wrong secret is refused', async () => {
  const sig = sign(RAW, 'msg_1', NOW, BODY);
  assert.equal(await verify(BODY + ' ', { id: 'msg_1', timestamp: String(NOW), signature: sig }, SECRET, NOW), 'bad_signature');
  assert.equal(await verify(BODY, { id: 'msg_2', timestamp: String(NOW), signature: sig }, SECRET, NOW), 'bad_signature');
  assert.equal(await verify(BODY, { id: 'msg_1', timestamp: String(NOW), signature: sig }, 'whsec_b3RoZXI=', NOW), 'bad_signature');
});

test('old or future events and missing headers are refused', async () => {
  const old = NOW - 301;
  assert.equal(await verify(BODY, { id: 'm', timestamp: String(old), signature: sign(RAW, 'm', old, BODY) }, SECRET, NOW), 'stale');
  assert.equal(await verify(BODY, { id: 'm', timestamp: String(NOW + 301), signature: 'v1,x' }, SECRET, NOW), 'stale');
  assert.equal(await verify(BODY, { id: null, timestamp: String(NOW), signature: 'v1,x' }, SECRET, NOW), 'missing');
  assert.equal(await verify(BODY, { id: 'm', timestamp: String(NOW), signature: 'v1,x' }, '', NOW), 'missing');
});

const USER = '3f1c2b9e-1111-4222-8333-444455556666';
const sub = (type: string, extra: Record<string, unknown> = {}) => ({
  type,
  data: {
    id: 'sub_1',
    status: 'active',
    customer_id: 'cus_1',
    current_period_end: '2027-01-04T10:00:00Z',
    modified_at: '2026-12-04T10:00:00Z',
    metadata: { reference_id: USER },
    ...extra,
  },
});

test('a subscription event becomes the account row', async () => {
  assert.deepEqual(subscriptionRow(sub('subscription.active')), {
    p_user_id: USER,
    p_provider: 'polar',
    p_customer_id: 'cus_1',
    p_subscription_id: 'sub_1',
    p_status: 'active',
    p_current_period_end: '2027-01-04T10:00:00Z',
    p_updated_at: '2026-12-04T10:00:00Z',
    p_email: null,
  });
});

test('canceling keeps the paid month; revoking ends it now', async () => {
  assert.equal(subscriptionRow(sub('subscription.canceled', { cancel_at_period_end: true }))?.p_status, 'active');
  const revoked = subscriptionRow(sub('subscription.revoked', { ended_at: '2026-12-04T11:00:00Z' }));
  assert.equal(revoked?.p_status, 'canceled');
  assert.equal(revoked?.p_current_period_end, '2026-12-04T11:00:00Z');
});

test('the customer external id is used when the checkout had no reference', async () => {
  const row = subscriptionRow(sub('subscription.updated', { metadata: {}, customer: { id: 'cus_9', external_id: USER } }));
  assert.equal(row?.p_user_id, USER);
});

test('other events, and events not tied to a real account id, are ignored', async () => {
  assert.equal(subscriptionRow({ type: 'order.paid', data: { id: 'o' } }), null);
  assert.equal(subscriptionRow(sub('subscription.active', { metadata: { reference_id: 'not-an-id' } })), null);
  assert.equal(subscriptionRow(sub('subscription.active', { metadata: { reference_id: "x'; drop table" } })), null);
  assert.equal(subscriptionRow(null), null);
  assert.equal(subscriptionRow('text'), null);
});

test('a full refund ends the subscription; a partial one does not', async () => {
  const { refundedSubscription } = await import('./polar.ts');
  assert.equal(refundedSubscription({ type: 'order.refunded', data: { status: 'refunded', subscription_id: 'sub_1' } }), 'sub_1');
  assert.equal(refundedSubscription({ type: 'order.refunded', data: { status: 'partially_refunded', subscription_id: 'sub_1' } }), null);
  assert.equal(refundedSubscription({ type: 'order.refunded', data: { status: 'refunded', subscription_id: null } }), null);
  assert.equal(refundedSubscription({ type: 'order.paid', data: { status: 'refunded', subscription_id: 'sub_1' } }), null);
});

test('revoking calls Polar with the server token', async () => {
  const { revokeSubscription } = await import('./polar.ts');
  let seen: { url: string; method?: string; auth?: string } | null = null;
  const fake = (async (url: string, init?: RequestInit) => {
    seen = { url, method: init?.method, auth: (init?.headers as Record<string, string>).authorization };
    return new Response(null, { status: 204 });
  }) as unknown as typeof fetch;
  assert.equal(await revokeSubscription('sub_1', 'tok', fake), true);
  assert.deepEqual(seen, { url: 'https://api.polar.sh/v1/subscriptions/sub_1', method: 'DELETE', auth: 'Bearer tok' });
  const failing = (async () => new Response('x', { status: 500 })) as unknown as typeof fetch;
  assert.equal(await revokeSubscription('sub_1', 'tok', failing), false);
});
