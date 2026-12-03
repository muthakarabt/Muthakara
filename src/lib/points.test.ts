import assert from 'node:assert/strict';
import { test } from 'node:test';

import { splitPoints } from './points.ts';

test('numbered points inside a paragraph go one to a line, with a space between', () => {
  assert.equal(
    splitPoints('تقدمت الشبه الثلاث: 1- قولهم لا نشرك. 2- قولهم الشرك عبادة الأصنام. 3- قولهم نريد الشفاعة.'),
    'تقدمت الشبه الثلاث:\n\n1- قولهم لا نشرك.\n\n2- قولهم الشرك عبادة الأصنام.\n\n3- قولهم نريد الشفاعة.',
  );
});

test('ordinals with a colon count as points', () => {
  assert.equal(splitPoints('وهي أمور: الأولى: كذا. الثانية: كذا.'), 'وهي أمور:\n\nالأولى: كذا.\n\nالثانية: كذا.');
  assert.equal(splitPoints('أولاً: العلم.\nثانياً: العمل.'), 'أولاً: العلم.\n\nثانياً: العمل.');
});

test('a single number or ordinal is not a list, and words never change', () => {
  assert.equal(splitPoints('هذا الأصل الأول: معرفة الله.'), 'هذا الأصل الأول: معرفة الله.');
  assert.equal(splitPoints('توفي سنة 728 هـ'), 'توفي سنة 728 هـ');
  const t = 'يشير إلى: 1- أ\n2- ب\n3- ج';
  assert.equal(splitPoints(t).replace(/\s+/g, ' '), t.replace(/\s+/g, ' '));
});

test('any number of points splits, not only a few', () => {
  const many = Array.from({ length: 120 }, (_, i) => `${i + 1}- نقطة`).join(' ');
  const out = splitPoints(`النقاط: ${many}`).split('\n\n');
  assert.equal(out.length, 121);
  assert.equal(out[120], '120- نقطة');
});
