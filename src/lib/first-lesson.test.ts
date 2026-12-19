import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

import { firstLessonEnabled, isBrandNew } from './first-lesson.ts';

const saved = process.env.EXPO_PUBLIC_FIRST_LESSON;
afterEach(() => {
  if (saved === undefined) delete process.env.EXPO_PUBLIC_FIRST_LESSON;
  else process.env.EXPO_PUBLIC_FIRST_LESSON = saved;
});

test('the first-lesson card is off unless the flag is 1', () => {
  delete process.env.EXPO_PUBLIC_FIRST_LESSON;
  assert.equal(firstLessonEnabled(), false);
  process.env.EXPO_PUBLIC_FIRST_LESSON = '1';
  assert.equal(firstLessonEnabled(), true);
});

test('brand new means no parts at all', () => {
  assert.equal(isBrandNew(0), true);
  assert.equal(isBrandNew(3), false);
});
