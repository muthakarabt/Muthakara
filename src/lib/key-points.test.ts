import assert from 'node:assert/strict';
import { test } from 'node:test';

import { POINTS_PER_PAGE, keyPoints, keyPointsEnabled, pointsFor } from './key-points.ts';

const page = [
  'في هذا الدرس نتكلم عن الصلاة وما يتعلق بها.',
  'الصلاة هي التعبد لله بأقوال وأفعال مخصوصة مفتتحة بالتكبير ومختتمة بالتسليم.',
  'وكان الصحابة رضي الله عنهم يحافظون عليها في السفر والحضر.',
  '',
  'شروط الصلاة تسعة: 1- الإسلام. 2- العقل. 3- التمييز.',
].join('\n');

test('a religious page: the definition and the counted conditions, not the asides', () => {
  const points = keyPoints(page);
  assert.ok(points.includes('الصلاة هي التعبد لله بأقوال وأفعال مخصوصة مفتتحة بالتكبير ومختتمة بالتسليم.'));
  assert.ok(points.includes('شروط الصلاة تسعة:\n1- الإسلام.\n2- العقل.\n3- التمييز.'), 'the list stays whole, with what it is a list of');
  assert.ok(!points.some((p) => p.startsWith('في هذا الدرس')), 'the lesson intro is not a point');
  assert.ok(!points.some((p) => p.startsWith('وكان الصحابة')), 'a story sentence is not a point');
});

test('a science page (not religious): definition, types and numbers', () => {
  const text = [
    'Photosynthesis is the process by which plants make food from light.',
    'Scientists have studied plants for a very long time in many countries.',
    'There are two types of reactions: light reactions and dark reactions.',
    'About 90% of the plant dry mass comes from carbon dioxide.',
  ].join('\n');
  const points = keyPoints(text);
  assert.deepEqual(points, [
    'Photosynthesis is the process by which plants make food from light.',
    'There are two types of reactions: light reactions and dark reactions.',
    'About 90% of the plant dry mass comes from carbon dioxide.',
  ]);
});

test('an Arabic university page: the rule and the list, in the order of the page', () => {
  const text =
    'قانون الطلب ينص على أن الكمية المطلوبة تقل كلما زاد السعر. وهذا الكلام نسمعه كثيراً في حياتنا اليومية والأسواق. ' +
    'ومن أهم العوامل المؤثرة في الطلب الدخل والأذواق.';
  assert.deepEqual(keyPoints(text), [
    'قانون الطلب ينص على أن الكمية المطلوبة تقل كلما زاد السعر.',
    'ومن أهم العوامل المؤثرة في الطلب الدخل والأذواق.',
  ]);
});

test('every point is copied from the page word for word', () => {
  const words = new Set(page.split(/\s+/));
  for (const p of keyPoints(page)) for (const w of p.split(/\s+/)) assert.ok(words.has(w), `"${w}" is not on the page`);
});

test('a plain explanation with nothing marked keeps the first sentence of each paragraph', () => {
  const text = 'ذهب الطالب إلى المكتبة صباح اليوم الباكر. وجلس يقرأ طويلاً هناك.\n\nثم رجع إلى البيت بعد العصر مباشرة. وتغدى مع أهله.';
  assert.deepEqual(keyPoints(text), ['ذهب الطالب إلى المكتبة صباح اليوم الباكر.', 'ثم رجع إلى البيت بعد العصر مباشرة.']);
});

test('a long list is never cut: it goes on over a few points, each with its opening line', () => {
  const items = Array.from({ length: 30 }, (_, i) => `${i + 1}- مثال على الكلمة في الجملة ${String.fromCharCode(0x0628 + (i % 26))}ـ`);
  const points = keyPoints(`أمثلة الكلمة كثيرة:\n${items.join('\n')}`);
  const lines = points.flatMap((p) => p.split('\n')).filter((l) => l !== 'أمثلة الكلمة كثيرة:');
  assert.deepEqual(lines, items, 'every item, once, in order');
  assert.ok(points.length > 1);
  for (const p of points) assert.ok(p.startsWith('أمثلة الكلمة كثيرة:\n'));
});

test('at most a few points per page, the strongest ones, still in order', () => {
  const plain = Array.from({ length: 10 }, (_, i) => `يجب على الطالب أن يراجع الدرس رقم ${i + 1} في البيت.`).join(' ');
  const points = keyPoints(`تعريف الكلمة هو اللفظ المفرد الدال على معنى.\n${plain}`);
  assert.equal(points.length, POINTS_PER_PAGE);
  assert.equal(points[0], 'تعريف الكلمة هو اللفظ المفرد الدال على معنى.');
  const numbers = points.slice(1).map((p) => Number(p.match(/\d+/)![0]));
  assert.deepEqual(numbers, [...numbers].sort((a, b) => a - b));
});

test('the same sentence twice, page numbers and empty pages give no extra points', () => {
  assert.deepEqual(keyPoints(''), []);
  assert.deepEqual(keyPoints('12'), []);
  const twice = keyPoints('الفعل هو ما دل على حدث وزمن.\n\nالفعل هو ما دل على حدث وزمن.\n\n٤٥');
  assert.deepEqual(twice, ['الفعل هو ما دل على حدث وزمن.']);
});

test('bullets are tidied, the words are kept', () => {
  assert.deepEqual(keyPoints('- يجب غسل اليدين قبل الأكل وبعده\n- يجب النوم مبكراً كل ليلة'), [
    'يجب غسل اليدين قبل الأكل وبعده\nيجب النوم مبكراً كل ليلة',
  ]);
});

test('a lesson over several pages gets room for each page', () => {
  assert.equal(pointsFor(1), POINTS_PER_PAGE);
  assert.equal(pointsFor(3), POINTS_PER_PAGE * 3);
  assert.equal(pointsFor(0), POINTS_PER_PAGE);
});

test('the flag is off unless EXPO_PUBLIC_PDF_KEY_POINTS=1', () => {
  const saved = process.env.EXPO_PUBLIC_PDF_KEY_POINTS;
  try {
    delete process.env.EXPO_PUBLIC_PDF_KEY_POINTS;
    assert.equal(keyPointsEnabled(), false);
    process.env.EXPO_PUBLIC_PDF_KEY_POINTS = '1';
    assert.equal(keyPointsEnabled(), true);
  } finally {
    if (saved === undefined) delete process.env.EXPO_PUBLIC_PDF_KEY_POINTS;
    else process.env.EXPO_PUBLIC_PDF_KEY_POINTS = saved;
  }
});
