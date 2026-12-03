import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { BackupError, makeBackup, parseBackup, restoreBackup } from './backup.ts';
import type { SyncDb } from './sync.ts';

const BASE = `
  CREATE TABLE subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, created_at TEXT NOT NULL,
    game TEXT NOT NULL DEFAULT 'mix', exam_date TEXT NOT NULL DEFAULT '');
  CREATE TABLE pages (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, uri TEXT NOT NULL, label TEXT NOT NULL, position INTEGER NOT NULL, keywords TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL DEFAULT '', stage INTEGER NOT NULL DEFAULT 0, due TEXT, studied_on TEXT, last_reviewed TEXT,
    reviews INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '', qa INTEGER NOT NULL DEFAULT 0, important INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE xp_log (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL);
  CREATE TABLE study_log (day TEXT PRIMARY KEY, seconds INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recall_subjects (subject_id INTEGER PRIMARY KEY REFERENCES subjects(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'verbatim', pass INTEGER);
`;

function device(): SyncDb & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec(BASE);
  return {
    raw,
    execAsync: async (sql: string) => void raw.exec(sql),
    runAsync: async (sql: string, ...params: any[]) => {
      const r = raw.prepare(sql).run(...params);
      return { lastInsertRowId: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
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

test('a backup brings back subjects, texts and review dates on another device', async () => {
  const a = device();
  a.raw.exec(`INSERT INTO subjects (title, created_at, exam_date) VALUES ('فقه', '2026-11-01', '2026-12-20')`);
  a.raw.exec(`INSERT INTO pages (subject_id, kind, uri, label, position, text, stage, due, studied_on, created_at)
    VALUES (1, 'text', '', 'جزء 1', 1, 'نص المقطع', 2, '2026-12-05', '2026-11-20', '2026-11-01'),
           (1, 'image', 'file:///x.jpg', 'صورة', 2, '', 0, NULL, NULL, '2026-11-01')`);
  a.raw.exec(`INSERT INTO recall_subjects (subject_id, mode) VALUES (1, 'meaning')`);
  a.raw.exec(`INSERT INTO study_log (day, seconds) VALUES ('2026-12-01', 900)`);
  a.raw.exec(`INSERT INTO xp_log (day, amount, reason) VALUES ('2026-12-01', 10, 'study')`);

  const file = JSON.stringify(await makeBackup(a));
  const b = device();
  const done = await restoreBackup(b, parseBackup(file));
  assert.deepEqual(done, { subjects: 1, pages: 1 });
  const page = b.raw.prepare('SELECT * FROM pages').get() as any;
  assert.equal(page.text, 'نص المقطع');
  assert.equal(page.due, '2026-12-05');
  assert.equal(page.stage, 2);
  assert.equal((b.raw.prepare('SELECT exam_date FROM subjects').get() as any).exam_date, '2026-12-20');
  assert.equal((b.raw.prepare('SELECT mode FROM recall_subjects').get() as any).mode, 'meaning');
  assert.equal((b.raw.prepare('SELECT seconds FROM study_log').get() as any).seconds, 900);

  // Restoring again adds the subject again but does not double the points.
  await restoreBackup(b, parseBackup(file));
  assert.equal((b.raw.prepare('SELECT COUNT(*) AS n FROM subjects').get() as any).n, 2);
  assert.equal((b.raw.prepare('SELECT COUNT(*) AS n FROM xp_log').get() as any).n, 1);
});

test('other files are refused', () => {
  assert.throws(() => parseBackup('hello'), BackupError);
  assert.throws(() => parseBackup('{"app":"other","subjects":[],"pages":[]}'), BackupError);
});
