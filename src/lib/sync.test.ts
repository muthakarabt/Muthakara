import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { resolveMedia } from './media-store.ts';
import { migrateSync, runSync, wipeLocalData, type PulledRecord, type Remote, type SyncDb, type SyncRecord } from './sync.ts';

/** The app's tables as they are before sync existed (db.ts, schema version 4). */
const BASE = `
  CREATE TABLE subjects (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, created_at TEXT NOT NULL,
    game TEXT NOT NULL DEFAULT 'mix', exam_date TEXT NOT NULL DEFAULT '');
  CREATE TABLE pages (id INTEGER PRIMARY KEY AUTOINCREMENT, subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    kind TEXT NOT NULL, uri TEXT NOT NULL, label TEXT NOT NULL, position INTEGER NOT NULL, keywords TEXT NOT NULL DEFAULT '',
    question TEXT NOT NULL DEFAULT '', stage INTEGER NOT NULL DEFAULT 0, due TEXT, studied_on TEXT, last_reviewed TEXT,
    reviews INTEGER NOT NULL DEFAULT 0, lapses INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '', qa INTEGER NOT NULL DEFAULT 0, important INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE xp_log (id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, amount INTEGER NOT NULL, reason TEXT NOT NULL);
  CREATE TABLE study_log (day TEXT PRIMARY KEY, seconds INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE recall_subjects (subject_id INTEGER PRIMARY KEY REFERENCES subjects(id) ON DELETE CASCADE,
    mode TEXT NOT NULL DEFAULT 'verbatim', pass INTEGER);
  CREATE TABLE recall_log (id INTEGER PRIMARY KEY AUTOINCREMENT, page_id INTEGER NOT NULL, day TEXT NOT NULL);
`;

function device(): SyncDb {
  const raw = new DatabaseSync(':memory:');
  raw.exec('PRAGMA foreign_keys = ON');
  raw.exec(BASE);
  const db = {
    execAsync: async (sql: string) => void raw.exec(sql),
    runAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).run(...params),
    getAllAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).all(...params),
    getFirstAsync: async (sql: string, ...params: any[]) => raw.prepare(sql).get(...params) ?? null,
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
  };
  return db as unknown as SyncDb;
}

/** An in-memory stand-in for the Supabase table and storage, with the same "newer wins" rule. */
function server() {
  const rows = new Map<string, PulledRecord>();
  const files = new Map<string, string>();
  let clock = Date.parse('2026-01-01T00:00:00Z');
  const remote: Remote = {
    async push(records: SyncRecord[]) {
      for (const r of records) {
        const key = `${r.kind}/${r.uid}`;
        const old = rows.get(key);
        if (old && old.updated_at >= r.updated_at) continue;
        rows.set(key, { ...r, data: r.data && JSON.parse(JSON.stringify(r.data)), server_ts: new Date(clock++).toISOString() });
      }
    },
    async pull(since) {
      return [...rows.values()].filter((r) => !since || r.server_ts > since);
    },
    async uploadMedia(uid, uri) {
      const path = `user/${uid}`;
      files.set(path, uri);
      return path;
    },
    async removeMedia(paths) {
      for (const p of paths) files.delete(p);
    },
    async downloadMedia(path) {
      const data = files.get(path);
      if (!data) throw new Error('missing');
      return data;
    },
  };
  return { remote, rows, files };
}

const sleep = (ms = 5) => new Promise((r) => setTimeout(r, ms));

async function addSubject(db: SyncDb, title: string): Promise<number> {
  const r = (await db.runAsync("INSERT INTO subjects (title, created_at) VALUES (?, '2026-01-01')", title)) as any;
  return Number(r.lastInsertRowid);
}

async function addPage(db: SyncDb, subjectId: number, text: string, uri = '', kind = 'text'): Promise<number> {
  const r = (await db.runAsync(
    "INSERT INTO pages (subject_id, kind, uri, label, position, text, created_at) VALUES (?, ?, ?, 'p', 0, ?, '2026-01-01')",
    subjectId,
    kind,
    uri,
    text,
  )) as any;
  return Number(r.lastInsertRowid);
}

test('a lesson made on one device shows up on another, with its progress', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);

  const sid = await addSubject(a, 'أحياء');
  const pid = await addPage(a, sid, 'الخلية وحدة بناء الكائن الحي');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  const page = await b.getFirstAsync<any>('SELECT p.text, s.title FROM pages p JOIN subjects s ON s.id = p.subject_id');
  assert.equal(page.title, 'أحياء');
  assert.equal(page.text, 'الخلية وحدة بناء الكائن الحي');

  // Reviewing on B moves the page along; A picks that up.
  await sleep();
  await b.runAsync("UPDATE pages SET stage = 2, due = '2026-01-09', reviews = reviews + 1");
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  const onA = await a.getFirstAsync<any>('SELECT stage, due, reviews FROM pages WHERE id = ?', pid);
  assert.deepEqual({ ...onA }, { stage: 2, due: '2026-01-09', reviews: 1 });
});

test('lessons that were on the device before sign-in are uploaded on the first sync', async () => {
  const { remote, rows } = server();
  const a = device();
  const sid = await addSubject(a, 'قرآن');
  await addPage(a, sid, 'سورة الملك');
  await migrateSync(a); // the app update arrives after the lessons were made
  await runSync(a, remote, 'u1', 'A');
  assert.equal([...rows.values()].filter((r) => r.kind === 'subject').length, 1);
  assert.equal([...rows.values()].filter((r) => r.kind === 'page').length, 1);
});

test('two devices with their own lessons end up with both sets', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  await addSubject(a, 'رياضيات');
  await addSubject(b, 'فيزياء');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  const titles = async (db: SyncDb) => (await db.getAllAsync<any>('SELECT title FROM subjects ORDER BY title')).map((r) => r.title);
  assert.deepEqual(await titles(a), ['رياضيات', 'فيزياء']);
  assert.deepEqual(await titles(b), ['رياضيات', 'فيزياء']);
});

test('deleting a subject on one device removes it and its pages everywhere', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'تاريخ');
  await addPage(a, sid, 'الدولة الأموية');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  assert.equal((await b.getAllAsync('SELECT * FROM pages')).length, 1);

  await sleep();
  await a.runAsync('DELETE FROM pages WHERE subject_id = ?', sid);
  await a.runAsync('DELETE FROM subjects WHERE id = ?', sid);
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  assert.equal((await b.getAllAsync('SELECT * FROM subjects')).length, 0);
  assert.equal((await b.getAllAsync('SELECT * FROM pages')).length, 0);
});

test('an older edit never overwrites a newer one', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  await addSubject(a, 'كيمياء');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  // A renames first while offline, B renames later; A syncs last.
  await sleep();
  await a.runAsync("UPDATE subjects SET title = 'كيمياء ١'");
  await sleep();
  await b.runAsync("UPDATE subjects SET title = 'كيمياء عضوية'");
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  assert.equal((await a.getFirstAsync<any>('SELECT title FROM subjects')).title, 'كيمياء عضوية');
  assert.equal((await b.getFirstAsync<any>('SELECT title FROM subjects')).title, 'كيمياء عضوية');
});

test('settings follow the person, but keys and the device id stay on the device', async () => {
  const { remote, rows } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  await a.runAsync(`INSERT INTO settings (key, value) VALUES ('name', '"عبدالله"'), ('aiKey', '"sk-secret"'), ('deviceId', '"A"')`);
  await runSync(a, remote, 'u1', 'A');
  assert.ok(![...rows.keys()].some((k) => k.includes('aiKey') || k.includes('deviceId')));
  await runSync(b, remote, 'u1', 'B');
  assert.equal((await b.getFirstAsync<any>("SELECT value FROM settings WHERE key = 'name'")).value, '"عبدالله"');
  assert.equal(await b.getFirstAsync("SELECT value FROM settings WHERE key = 'aiKey'"), null);
});

test('study time from two devices on the same day is kept for each device', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  await a.runAsync("INSERT INTO study_log (day, seconds) VALUES ('2026-01-05', 600)");
  await b.runAsync("INSERT INTO study_log (day, seconds) VALUES ('2026-01-05', 300)");
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  const total = async (db: SyncDb) =>
    (
      await db.getFirstAsync<any>(
        "SELECT (SELECT COALESCE(SUM(seconds),0) FROM study_log WHERE day = '2026-01-05') + (SELECT COALESCE(SUM(seconds),0) FROM study_remote WHERE day = '2026-01-05') AS s",
      )
    ).s;
  assert.equal(await total(a), 900);
  assert.equal(await total(b), 900);
});

test('photos are uploaded once and downloaded on the other device', async () => {
  const { remote, files } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'صور');
  await addPage(a, sid, '', 'data:image/jpeg;base64,AAAA', 'image');
  await runSync(a, remote, 'u1', 'A');
  await runSync(a, remote, 'u1', 'A');
  assert.equal(files.size, 1);
  await runSync(b, remote, 'u1', 'B');
  // On the web the photo is kept once, out of the page row, and the page refers to it.
  const kept = (await b.getFirstAsync<any>('SELECT uri FROM pages')).uri;
  assert.ok(kept.startsWith('mediadb:'));
  assert.equal(await resolveMedia(b, kept), 'data:image/jpeg;base64,AAAA');
  // Saving the downloaded photo is not a new edit, so nothing goes back up.
  const second = await runSync(b, remote, 'u1', 'B');
  assert.equal(second.pushed, 0);
});

test('signing out clears the device, and a new account starts from scratch', async () => {
  const { remote } = server();
  const a = device();
  await migrateSync(a);
  await addSubject(a, 'خاص');
  await runSync(a, remote, 'u1', 'A');
  await wipeLocalData(a);
  assert.equal((await a.getAllAsync('SELECT * FROM subjects')).length, 0);
  assert.equal((await a.getAllAsync('SELECT * FROM sync_deleted')).length, 0);

  const other = server();
  await runSync(a, other.remote, 'u2', 'A');
  assert.equal(other.rows.size, 0);
});

test("the commentator's explanation under a part of the author's text syncs with it", async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'كشف الشبهات');
  const pid = await addPage(a, sid, 'وأطعت الله ونحرت له، هل هذا عبادة؟');
  await a.runAsync('UPDATE pages SET explain = ? WHERE id = ?', 'يعني أن الذبح عبادة لا تصرف إلا لله.', pid);
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');
  const page = await b.getFirstAsync<any>('SELECT text, explain FROM pages');
  assert.equal(page.explain, 'يعني أن الذبح عبادة لا تصرف إلا لله.');
});

test('deleting a page removes its photo from storage too', async () => {
  const { remote, files } = server();
  const a = device();
  await migrateSync(a);
  const sid = await addSubject(a, 'أحياء');
  const pid = await addPage(a, sid, '', 'file:///cell.jpg', 'image');
  await runSync(a, remote, 'u1', 'A');
  assert.equal(files.size, 1);

  await a.runAsync('DELETE FROM pages WHERE id = ?', pid);
  await runSync(a, remote, 'u1', 'A');
  assert.equal(files.size, 0);
});

test('deleting a subject removes the photos of all its pages', async () => {
  const { remote, files } = server();
  const a = device();
  await migrateSync(a);
  const sid = await addSubject(a, 'أحياء');
  await addPage(a, sid, '', 'file:///1.jpg', 'image');
  await addPage(a, sid, '', 'file:///2.jpg', 'image');
  await runSync(a, remote, 'u1', 'A');
  assert.equal(files.size, 2);

  await a.runAsync('DELETE FROM subjects WHERE id = ?', sid);
  await runSync(a, remote, 'u1', 'A');
  assert.equal(files.size, 0);
});

test('a review on one device and a note edit on another, both offline: neither is lost', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'تاريخ');
  await addPage(a, sid, 'سقوط الأندلس سنة 1492');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  // A reviews first (offline), B edits the notes later (offline). B syncs first, then A.
  await sleep();
  await a.runAsync("UPDATE pages SET stage = 1, due = '2026-01-05', last_reviewed = '2026-01-02', reviews = 1");
  await sleep();
  await b.runAsync("UPDATE pages SET keywords = 'الأندلس: آخر ممالك المسلمين في إسبانيا'");
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  for (const db of [a, b]) {
    const p = await db.getFirstAsync<any>('SELECT keywords, stage, due, reviews FROM pages');
    assert.equal(p.keywords, 'الأندلس: آخر ممالك المسلمين في إسبانيا');
    assert.deepEqual({ stage: p.stage, due: p.due, reviews: p.reviews }, { stage: 1, due: '2026-01-05', reviews: 1 });
  }
});

test('a note edit made after a review on another device keeps the review when it syncs first', async () => {
  const { remote } = server();
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'تاريخ');
  await addPage(a, sid, 'معركة اليرموك');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  // A reviews and syncs; B, offline, edits the notes later and then syncs.
  await sleep();
  await a.runAsync("UPDATE pages SET stage = 1, due = '2026-01-05', last_reviewed = '2026-01-02', reviews = 1");
  await runSync(a, remote, 'u1', 'A');
  await sleep();
  await b.runAsync("UPDATE pages SET question = 'متى كانت معركة اليرموك؟'");
  await runSync(b, remote, 'u1', 'B');
  await runSync(b, remote, 'u1', 'B');
  await runSync(a, remote, 'u1', 'A');
  await runSync(b, remote, 'u1', 'B');

  for (const db of [a, b]) {
    const p = await db.getFirstAsync<any>('SELECT question, due, reviews FROM pages');
    assert.equal(p.question, 'متى كانت معركة اليرموك؟');
    assert.deepEqual({ due: p.due, reviews: p.reviews }, { due: '2026-01-05', reviews: 1 });
  }
});

test('a PDF saved as many pages is uploaded and downloaded once', async () => {
  const { remote, files } = server();
  let uploads = 0;
  let downloads = 0;
  const counting = {
    ...remote,
    uploadMedia: (uid: string, uri: string, kind: string) => (uploads++, remote.uploadMedia(uid, uri, kind)),
    downloadMedia: (path: string, kind: string) => (downloads++, remote.downloadMedia(path, kind)),
  };
  const a = device();
  const b = device();
  await migrateSync(a);
  await migrateSync(b);
  const sid = await addSubject(a, 'كتاب');
  for (let i = 0; i < 5; i++) await addPage(a, sid, '', 'file:///book.pdf', 'pdf');
  await runSync(a, counting, 'u1', 'A');
  assert.equal(uploads, 1);
  assert.equal(files.size, 1);

  await runSync(b, counting, 'u1', 'B');
  assert.equal(downloads, 1);
  const uris = await b.getAllAsync<any>('SELECT DISTINCT uri FROM pages');
  assert.deepEqual(uris.map((u: any) => u.uri), ['file:///book.pdf']);
});
