import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const schema = readFileSync(new URL('../../supabase/schema.sql', import.meta.url), 'utf8');

test('the database counts the free uses from its functions, never a number typed in place', () => {
  assert.ok(!/greatest\(0,\s*\d+\s*-/.test(schema), 'a hard-coded free-use number is back in schema.sql');
});

test('the trial switch is one number, and ending it is changing that number to 0', () => {
  const m = /function public\.ai_free_trial_uses\(\)[\s\S]*?select (\d+);/.exec(schema);
  assert.ok(m, 'ai_free_trial_uses() not found in schema.sql');
  assert.equal(Number(m[1]), 20);
});

test('the first-100 rule stays: 10 for the first 100 accounts, 5 after', () => {
  assert.match(schema, /ai_early_places\(\) returns integer[\s\S]*?select 100;/);
  assert.match(schema, /ai_early_uses\(\) returns integer[\s\S]*?select 10;/);
  assert.match(schema, /ai_normal_uses\(\) returns integer[\s\S]*?select 5;/);
});
