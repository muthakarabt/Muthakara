/**
 * Guards the rule that AI, speech and payment keys live only on the server
 * (netlify/functions). Everything under src/ is bundled into the app, where anyone can read it.
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

const ROOT = new URL('..', import.meta.url).pathname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.(ts|tsx|js)$/.test(name) && !name.endsWith('.test.ts') ? [path] : [];
  });
}

const sources = files(ROOT).map((path) => ({ path: path.slice(ROOT.length), text: readFileSync(path, 'utf8') }));

test('the app reads only public (EXPO_PUBLIC_) settings', () => {
  for (const { path, text } of sources) {
    for (const [, name] of text.matchAll(/process\.env\.([A-Za-z_]+)/g)) {
      assert.ok(name.startsWith('EXPO_PUBLIC_') || name === 'NODE_ENV', `${path} reads ${name}: server settings must not reach the app`);
    }
  }
});

test('no secret key is written into the app', () => {
  const secret = /sk-ant-[\w-]{10,}|sk_live_[\w]{10,}|sk_test_[\w]{10,}|rk_live_[\w]{10,}|whsec_[\w]{10,}|AIza[\w-]{30,}|service_role/;
  for (const { path, text } of sources) assert.ok(!secret.test(text), `${path} contains what looks like a secret key`);
});

test('no EXPO_PUBLIC_ setting is named like a secret', () => {
  for (const { path, text } of sources) {
    for (const [, name] of text.matchAll(/EXPO_PUBLIC_([A-Z_]+)/g)) {
      assert.ok(!/SECRET|API_KEY|SERVICE|PRIVATE|WEBHOOK|AZURE|ANTHROPIC|STRIPE_SK/.test(name), `${path}: EXPO_PUBLIC_${name} would be public`);
    }
  }
});
