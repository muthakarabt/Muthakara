import assert from 'node:assert/strict';
import { test } from 'node:test';

import { safeReturn } from '../functions/captcha.mts';

test('the token only goes back to the app', () => {
  assert.equal(safeReturn('muthakara://captcha'), 'muthakara://captcha');
  assert.equal(safeReturn('exp://192.168.1.2:8081/--/captcha'), 'exp://192.168.1.2:8081/--/captcha');
  assert.equal(safeReturn('https://evil.example/steal'), null);
  assert.equal(safeReturn('muthakara://x"><script>'), null);
  assert.equal(safeReturn(null), null);
});
