import assert from 'node:assert/strict';
import { test } from 'node:test';

import { addAccount, addSighting } from './watch.ts';

test('sightings count up and keep the first time', () => {
  const a = addSighting(null, 100, 'x');
  assert.deepEqual(a, { count: 1, first: 100, last: 100, detail: 'x' });
  const b = addSighting(a, 200, 'y');
  assert.deepEqual(b, { count: 2, first: 100, last: 200, detail: 'y' });
  assert.equal(addSighting('junk', 5, '').count, 1);
});

test('an address is noted when it reaches the threshold of accounts', () => {
  let list: unknown = null;
  const crossed: boolean[] = [];
  for (const id of ['a', 'b', 'a', 'c', 'd']) {
    const r = addAccount(list, id, 3);
    list = r.list;
    crossed.push(r.crossed);
  }
  assert.deepEqual(crossed, [false, false, false, true, true]);
  assert.deepEqual(list, ['a', 'b', 'c', 'd']);
});

test('the same account again is never noted', () => {
  assert.equal(addAccount(['a', 'b', 'c'], 'a', 2).crossed, false);
});

test('the list stays bounded', () => {
  const many = Array.from({ length: 60 }, (_, i) => `u${i}`);
  assert.equal(addAccount(many, 'new', 5).list.length, 50);
});
