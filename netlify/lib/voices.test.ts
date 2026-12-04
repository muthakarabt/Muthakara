import assert from 'node:assert/strict';
import { test } from 'node:test';

import { arabicVoice } from './voices.ts';

test('a known voice key maps to its Azure voice', () => {
  assert.deepEqual(arabicVoice('fatima'), { lang: 'ar-AE', name: 'ar-AE-FatimaNeural' });
  assert.deepEqual(arabicVoice('hamed'), { lang: 'ar-SA', name: 'ar-SA-HamedNeural' });
});

test('anything else falls back to the default, never to a raw name', () => {
  assert.equal(arabicVoice(undefined).name, 'ar-AE-HamdanNeural');
  assert.equal(arabicVoice('ar-SA-HamedNeural').name, 'ar-AE-HamdanNeural');
  assert.equal(arabicVoice('__proto__').name, 'ar-AE-HamdanNeural');
  assert.equal(arabicVoice('x', 'ar-SA-ZariyahNeural').lang, 'ar-SA');
});
