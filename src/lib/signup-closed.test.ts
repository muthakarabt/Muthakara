import assert from 'node:assert/strict';
import { test } from 'node:test';

import { closedSignupFromUrl } from './signup-closed.ts';

test('recognises a closed sign-up coming back from Google, in the query or the hash', () => {
  assert.equal(closedSignupFromUrl('?error=server_error&error_description=Database+error+saving+new+user', ''), true);
  assert.equal(closedSignupFromUrl('', '#error=server_error&error_code=unexpected_failure&error_description=signups_closed'), true);
});

test('ordinary pages and other errors are not taken for it', () => {
  assert.equal(closedSignupFromUrl('', ''), false);
  assert.equal(closedSignupFromUrl('?code=abc123', ''), false);
  assert.equal(closedSignupFromUrl('?error=access_denied&error_description=The+user+denied+access', ''), false);
});
