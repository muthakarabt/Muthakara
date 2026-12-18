import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { designPageEnabled } from './design-page.ts';

const saved = process.env.EXPO_PUBLIC_DESIGN_PAGE;
afterEach(() => {
  if (saved === undefined) delete process.env.EXPO_PUBLIC_DESIGN_PAGE;
  else process.env.EXPO_PUBLIC_DESIGN_PAGE = saved;
});

test('the design page is off unless the flag is "1"', () => {
  delete process.env.EXPO_PUBLIC_DESIGN_PAGE;
  assert.equal(designPageEnabled(), false);
  process.env.EXPO_PUBLIC_DESIGN_PAGE = '0';
  assert.equal(designPageEnabled(), false);
  process.env.EXPO_PUBLIC_DESIGN_PAGE = '1';
  assert.equal(designPageEnabled(), true);
});
