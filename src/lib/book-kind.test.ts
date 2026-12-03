import assert from 'node:assert/strict';
import { test } from 'node:test';

import { suggestBookKind } from './book-kind.ts';

test('a commentary that quotes the author is "text with commentary"', () => {
  const pages = [
    'قال المؤلف رحمه الله: واعلم أن هذه الشبه الثلاث هي أكبر ما عندهم.\nالشرح: يريد الشيخ أن يبين أن المشركين...',
    'قوله: «فإن قال» يعني إذا احتج عليك. قال المصنف رحمه الله تعالى: ...',
  ];
  assert.equal(suggestBookKind(pages), 'matn');
});

test('a sheet of marked questions and answers is "questions and answers"', () => {
  const pages = ['س1: ما هو الطلب؟\nج: الكمية...\nس2: ما العرض؟\nج: ...\nس3: عرّف السعر؟\nج: ...'];
  assert.equal(suggestBookKind(pages), 'all');
});

test('ordinary lesson text is "ordinary"', () => {
  assert.equal(suggestBookKind(['الخلية هي وحدة البناء في الكائن الحي. وتتكون من غشاء ونواة.']), 'marked');
  assert.equal(suggestBookKind([]), 'marked');
});
