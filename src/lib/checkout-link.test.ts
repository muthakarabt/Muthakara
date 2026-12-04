import assert from 'node:assert/strict';
import { test } from 'node:test';

import { checkoutUrl, POLAR_CHECKOUT } from './checkout-link.ts';

test('the checkout link carries the account id and email', () => {
  const url = new URL(checkoutUrl('3f1c2b9e-1111-4222-8333-444455556666', 'a+b@example.com'));
  assert.equal(`${url.origin}${url.pathname}`, POLAR_CHECKOUT);
  assert.equal(url.searchParams.get('reference_id'), '3f1c2b9e-1111-4222-8333-444455556666');
  assert.equal(url.searchParams.get('customer_email'), 'a+b@example.com');
});

test('no email, no customer_email', () => {
  assert.equal(new URL(checkoutUrl('u1')).searchParams.has('customer_email'), false);
});
