import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { dropUnusedMedia, migrateMedia, resolveMedia, storeInline } from './media-store.ts';
import type { SyncDb } from './sync.ts';

function device(): SyncDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec("CREATE TABLE pages (id INTEGER PRIMARY KEY, uri TEXT NOT NULL DEFAULT '')");
  return {
    raw,
    execAsync: async (sql: string) => void raw.exec(sql),
    runAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).run(...params) as any,
    getAllAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).all(...params) as any,
    getFirstAsync: async (sql: string, ...params: any[]) => (raw.prepare(sql).get(...params) ?? null) as any,
    withTransactionAsync: async (fn: () => Promise<void>) => {
      raw.exec('BEGIN');
      try {
        await fn();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
  } as any;
}

const PDF = 'data:application/pdf;base64,' + 'A'.repeat(1000);

test('a PDF in 100 page rows is moved out and kept once', async () => {
  const db = device();
  for (let i = 0; i < 100; i++) db.raw.prepare('INSERT INTO pages (uri) VALUES (?)').run(PDF);
  await migrateMedia(db);
  assert.equal((db.raw.prepare('SELECT COUNT(*) AS n FROM media_blobs').get() as any).n, 1);
  const refs = db.raw.prepare('SELECT DISTINCT uri FROM pages').all() as any[];
  assert.equal(refs.length, 1);
  assert.equal(await resolveMedia(db, refs[0].uri), PDF);
});

test('the same file stored twice is kept once; file paths are left alone', async () => {
  const db = device();
  await migrateMedia(db);
  assert.equal(await storeInline(db, PDF), await storeInline(db, PDF));
  assert.equal(await storeInline(db, 'file:///a.jpg'), 'file:///a.jpg');
  assert.equal(await resolveMedia(db, 'file:///a.jpg'), 'file:///a.jpg');
});

test('a kept file goes when no page uses it', async () => {
  const db = device();
  const ref = await storeInline(db, PDF);
  db.raw.prepare('INSERT INTO pages (uri) VALUES (?)').run(ref);
  await dropUnusedMedia(db);
  assert.equal(await resolveMedia(db, ref), PDF);
  db.raw.exec('DELETE FROM pages');
  await dropUnusedMedia(db);
  assert.equal(await resolveMedia(db, ref), '');
});
