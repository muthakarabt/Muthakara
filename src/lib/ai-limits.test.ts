import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { FREE_AI_USES } from './ai-limits.ts';

const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');

test('the free AI uses in the app text match the database number', () => {
  const m = /function public\.ai_free_uses\(\)[\s\S]*?select (\d+);/.exec(schema);
  assert.ok(m, 'ai_free_uses() not found in schema.sql');
  assert.equal(Number(m[1]), FREE_AI_USES);
});

test('the database counts the free uses from that one function', () => {
  // No other place may hard-code the number again.
  assert.ok(!/greatest\(0,\s*\d+\s*-/.test(schema), 'a hard-coded free-use number is back in schema.sql');
});
