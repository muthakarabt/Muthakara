import assert from 'node:assert/strict';
import { test } from 'node:test';

import { downsample, encodeWav } from './wav.ts';

test('downsample averages 48 kHz to 16 kHz', () => {
  const out = downsample(new Float32Array([0, 0.3, 0.6, 1, 1, 1]), 48000);
  assert.equal(out.length, 2);
  assert.ok(Math.abs(out[0] - 0.3) < 1e-6);
  assert.equal(out[1], 1);
});

test('downsample leaves 16 kHz alone', () => {
  const input = new Float32Array([0.1, 0.2]);
  assert.equal(downsample(input, 16000), input);
});

test('encodeWav writes a 16 kHz 16-bit mono header and clipped samples', () => {
  const wav = encodeWav(new Float32Array([0, 1, -1, 2]));
  const view = new DataView(wav.buffer);
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(wav.slice(8, 12)), 'WAVE');
  assert.equal(wav.length, 44 + 8);
  assert.equal(view.getUint16(22, true), 1);
  assert.equal(view.getUint32(24, true), 16000);
  assert.equal(view.getUint16(34, true), 16);
  assert.equal(view.getUint32(40, true), 8);
  assert.deepEqual([0, 1, 2, 3].map((i) => view.getInt16(44 + i * 2, true)), [0, 32767, -32768, 32767]);
});
