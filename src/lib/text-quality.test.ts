import assert from 'node:assert/strict';
import { test } from 'node:test';

import { cleanShare, looksGarbled } from './text-quality.ts';

// From a real PDF ("شرح كتاب كشف الشبهات") whose hidden text layer is broken.
const BROKEN = `1( o n r n .71.>)G gLY8 Jq ,..!>&0 Jq %1!b %1uD -! G , yL<tC q q :d.vvrvv0
,Lvv2vvt$G cLvvSvv .vv1 Qvv2vv!vv9vv0 )vv# AGQh 2vv!vvVvv0 S.vv(vv G
Zvvcvv1 :dG&vvvvvvvv0 a ?I0V G gK+ %uD .$k gAGQh 2!V0h ,%!P# .+h "+...`;
const BROKEN2 = `v(v G :v!vGO fEh ,7v(v?v G d.vGO 2vk Jv1vD.v9v G "v+C )v# S.v(v G dv#
vv1vk dvlvR 6 .e0O)Gh J1D.9 G /!b :# GPE ,-9b.lR "+C )# :(t v1.&K1 q "v1`;

test('the broken PDF text is caught', () => {
  assert.equal(looksGarbled(BROKEN), true);
  assert.equal(looksGarbled(BROKEN2), true);
});

test('normal Arabic is fine, with vowel marks, numbers and punctuation', () => {
  assert.equal(looksGarbled('الميتوكوندريا مصنع الطاقة في الخلية، وتنتج جزيئات الطاقة عبر التنفس الخلوي.'), false);
  assert.equal(looksGarbled('قال الله تعالى: ﴿إِنَّ الصَّلَاةَ تَنْهَىٰ عَنِ الْفَحْشَاءِ﴾ (العنكبوت: ٤٥).'), false);
  assert.equal(looksGarbled('السؤال 3: ما هي أقسام التوحيد؟ الجواب: ثلاثة أقسام.'), false);
});

test('normal English is fine', () => {
  assert.equal(looksGarbled('Mitochondria are the powerhouse of the cell. They make ATP through respiration (see page 12).'), false);
  assert.equal(looksGarbled("The cell's nucleus holds DNA and controls what the cell does."), false);
});

test('mixed Arabic and English is fine', () => {
  assert.equal(looksGarbled('تنتج الميتوكوندريا جزيء ATP عبر التنفس الخلوي Cellular respiration في الخلية.'), false);
});

test('very short text is never called broken', () => {
  assert.equal(looksGarbled('gLY8 Jq'), false);
});

test('cleanShare is high for words and low for symbols', () => {
  assert.ok(cleanShare('هذا نص عادي تماماً') > 0.95);
  assert.ok(cleanShare(BROKEN) < 0.5);
});
