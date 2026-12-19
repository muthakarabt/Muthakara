import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { accountFirstEnabled } from './account-first.ts';

const saved = process.env.EXPO_PUBLIC_ACCOUNT_FIRST;
afterEach(() => {
  if (saved === undefined) delete process.env.EXPO_PUBLIC_ACCOUNT_FIRST;
  else process.env.EXPO_PUBLIC_ACCOUNT_FIRST = saved;
});

test('account first is off unless the flag is "1"', () => {
  delete process.env.EXPO_PUBLIC_ACCOUNT_FIRST;
  assert.equal(accountFirstEnabled(), false);
  process.env.EXPO_PUBLIC_ACCOUNT_FIRST = '1';
  assert.equal(accountFirstEnabled(), true);
});
