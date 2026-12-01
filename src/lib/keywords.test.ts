import assert from 'node:assert/strict';
import { test } from 'node:test';

import { parseKeywords } from './keywords.ts';

test('terms with definitions, one per line', () => {
  assert.deepEqual(parseKeywords('التوحيد: إفراد الله بالعبادة.\nالشرك الأكبر: صرف شيء من العبادة لغير الله.'), [
    { term: 'التوحيد', definition: 'إفراد الله بالعبادة.' },
    { term: 'الشرك الأكبر', definition: 'صرف شيء من العبادة لغير الله.' },
  ]);
});

test('older notes joined by a dot still work', () => {
  assert.deepEqual(parseKeywords('الميتوكوندريا · الطاقة · التنفس الخلوي'), [
    { term: 'الميتوكوندريا', definition: '' },
    { term: 'الطاقة', definition: '' },
    { term: 'التنفس الخلوي', definition: '' },
  ]);
});

test('a typed summary without a colon is kept whole', () => {
  assert.deepEqual(parseKeywords('الخلية وحدة بناء الكائن الحي'), [{ term: 'الخلية وحدة بناء الكائن الحي', definition: '' }]);
});

test('bullets and blank lines are dropped, English works', () => {
  assert.deepEqual(parseKeywords('- Mitochondria: makes the cell\'s energy\n\n• ATP: the energy molecule'), [
    { term: 'Mitochondria', definition: "makes the cell's energy" },
    { term: 'ATP', definition: 'the energy molecule' },
  ]);
});

test('empty notes give nothing', () => {
  assert.deepEqual(parseKeywords('  '), []);
});
