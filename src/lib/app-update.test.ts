import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isUpdateError } from './app-update.ts';

test('a missing script after a new deploy counts as an update', () => {
  assert.equal(
    isUpdateError(
      new Error(
        'Loading module https://muthakara.netlify.app/_expo/static/js/web/index-dc8c5f27b062bddcef1801331680f475.js failed.',
      ),
    ),
    true,
  );
  assert.equal(isUpdateError(new TypeError('Failed to fetch dynamically imported module: https://x/a.js')), true);
  assert.equal(isUpdateError(new TypeError('Importing a module script failed.')), true);
  assert.equal(isUpdateError(new SyntaxError("Unexpected token '<'")), true);
  const chunk = new Error('Loading chunk 7 failed.');
  chunk.name = 'ChunkLoadError';
  assert.equal(isUpdateError(chunk), true);
});

test('other errors are not mistaken for an update', () => {
  assert.equal(isUpdateError(new Error('database is locked')), false);
  assert.equal(isUpdateError(new Error("Cannot read properties of undefined (reading 'id')")), false);
  assert.equal(isUpdateError(undefined), false);
  assert.equal(isUpdateError({ message: 'Loading module x failed' }), false);
});
