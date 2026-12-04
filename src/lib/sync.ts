/**
 * Cloud backup and sync between devices.
 *
 * The on-device SQLite database stays the source the app reads and writes, so
 * everything keeps working offline. Triggers stamp every changed row with a
 * random `uid` and an `updated_at` time (ms) and remember deletions. A sync
 * pushes the rows changed since the last push, pulls what other devices
 * changed since the last pull, and the newer change wins.
 *
 * No path aliases here: the tests load this file straight into Node.
 */
import type { SQLiteDatabase } from 'expo-sqlite';

import { dropUnusedMedia, resolveMedia, storeInline } from './media-store.ts';

export type SyncDb = Pick<SQLiteDatabase, 'execAsync' | 'runAsync' | 'getAllAsync' | 'getFirstAsync' | 'withTransactionAsync'>;

export type Kind = 'setting' | 'subject' | 'page' | 'recall' | 'xp' | 'study';

export type SyncRecord = {
  kind: Kind;
  uid: string;
  data: Record<string, unknown> | null;
  updated_at: number;
  deleted: boolean;
};

export type PulledRecord = SyncRecord & { server_ts: string };

export interface Remote {
  /** Saves records; the server keeps whichever version is newer. */
  push(records: SyncRecord[]): Promise<void>;
  /** Everything changed on the server after `since` (or all of it when null). */
  pull(since: string | null): Promise<PulledRecord[]>;
  /** Uploads a page's photo/PDF and returns its storage path. */
  uploadMedia(uid: string, uri: string, kind: string): Promise<string>;
  /** Downloads a stored photo/PDF and returns a uri the app can show. */
  downloadMedia(path: string, kind: string): Promise<string>;
  /** Removes stored photos/PDFs of deleted pages. */
  removeMedia(paths: string[]): Promise<void>;
}

/** Settings that follow the person to every device. Keys, the device id and per-device prompts stay put. */
export const SYNCED_SETTINGS = [
  'name',
  'language',
  'gender',
  'profile',
  'onboarded',
  'dailyMinutes',
  'answerSeconds',
  'listenRepeats',
  'reminderEnabled',
  'reminderHour',
  'reminderMinute',
  'sound',
  'aiCloud',
  'aiModel',
  'breaksEnabled',
  'focusMinutes',
  'breakMinutes',
];

const NOW = `CAST((julianday('now') - 2440587.5) * 86400000 AS INTEGER)`;
const NEW_UID = `lower(hex(randomblob(16)))`;

async function columns(db: SyncDb, table: string): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return new Set(rows.map((r) => r.name));
}

async function addColumn(db: SyncDb, table: string, column: string, type: string): Promise<boolean> {
  if ((await columns(db, table)).has(column)) return false;
  await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  return true;
}

const PAGE_COLUMNS =
  'subject_id, kind, label, position, text, keywords, question, qa, important, stage, due, studied_on, last_reviewed, reviews, lapses, media_path, explain';

/** Adds the sync columns, tables and triggers. Safe to run on every start. */
export async function migrateSync(db: SyncDb): Promise<void> {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS sync_deleted (kind TEXT NOT NULL, uid TEXT NOT NULL, deleted_at INTEGER NOT NULL, PRIMARY KEY (kind, uid));
    CREATE TABLE IF NOT EXISTS sync_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS study_remote (day TEXT NOT NULL, device TEXT NOT NULL, seconds INTEGER NOT NULL, PRIMARY KEY (day, device));
  `);

  let changed = false;
  for (const table of ['subjects', 'pages', 'xp_log']) {
    if (await addColumn(db, table, 'uid', 'TEXT')) {
      changed = true;
      await db.execAsync(`UPDATE ${table} SET uid = ${NEW_UID} WHERE uid IS NULL`);
      await db.execAsync(`CREATE UNIQUE INDEX IF NOT EXISTS ${table}_uid ON ${table}(uid)`);
    }
  }
  for (const table of ['subjects', 'pages', 'xp_log', 'recall_subjects', 'settings', 'study_log']) {
    if (await addColumn(db, table, 'updated_at', 'INTEGER NOT NULL DEFAULT 0')) changed = true;
  }
  if (await addColumn(db, 'pages', 'media_path', "TEXT NOT NULL DEFAULT ''")) changed = true;
  // The commentator's explanation under a part of the author's text: read, not memorised or tested.
  await addColumn(db, 'pages', 'explain', "TEXT NOT NULL DEFAULT ''");
  // A deleted page remembers its stored photo/PDF, so the file can be removed from storage too.
  // Older installs have a delete trigger without it: replace that trigger once.
  if (await addColumn(db, 'sync_deleted', 'media_path', "TEXT NOT NULL DEFAULT ''")) {
    await db.execAsync('DROP TRIGGER IF EXISTS pages_sync_delete');
  }
  if (changed) {
    for (const table of ['subjects', 'pages', 'xp_log', 'recall_subjects', 'settings', 'study_log']) {
      await db.execAsync(`UPDATE ${table} SET updated_at = ${NOW} WHERE updated_at = 0`);
    }
  }

  // Writes that come from the server carry their own updated_at, so these
  // triggers only stamp changes made on this device: a new row still has
  // updated_at = 0, and a local edit leaves updated_at as it was.
  // `watched` limits which columns count as an edit (a page's local file path does not).
  const stamp = (table: string, withUid: boolean, watched = '') => `
    CREATE TRIGGER IF NOT EXISTS ${table}_sync_insert AFTER INSERT ON ${table} WHEN NEW.updated_at = 0
    BEGIN
      UPDATE ${table} SET ${withUid ? `uid = COALESCE(NEW.uid, ${NEW_UID}), ` : ''}updated_at = ${NOW} WHERE rowid = NEW.rowid;
    END;
    CREATE TRIGGER IF NOT EXISTS ${table}_sync_update AFTER UPDATE ${watched ? `OF ${watched} ` : ''}ON ${table} WHEN NEW.updated_at = OLD.updated_at
    BEGIN
      UPDATE ${table} SET updated_at = ${NOW} WHERE rowid = NEW.rowid;
    END;`;
  const tombstone = (table: string, kind: Kind, media = false) => `
    CREATE TRIGGER IF NOT EXISTS ${table}_sync_delete AFTER DELETE ON ${table} WHEN OLD.uid IS NOT NULL
    BEGIN
      INSERT OR REPLACE INTO sync_deleted (kind, uid, deleted_at${media ? ', media_path' : ''})
        VALUES ('${kind}', OLD.uid, ${NOW}${media ? ', OLD.media_path' : ''});
    END;`;
  await db.execAsync(
    [
      stamp('subjects', true),
      tombstone('subjects', 'subject'),
      // Every synced page column; add new ones here too.
      stamp('pages', true, PAGE_COLUMNS),
      tombstone('pages', 'page', true),
      stamp('xp_log', true),
      stamp('recall_subjects', false),
      stamp('settings', false),
      stamp('study_log', false),
    ].join('\n'),
  );
}

// ---------- state ----------

export async function getSyncState(db: SyncDb, key: string): Promise<string | null> {
  const row = await db.getFirstAsync<{ value: string }>('SELECT value FROM sync_state WHERE key = ?', key);
  return row?.value ?? null;
}

export async function setSyncState(db: SyncDb, key: string, value: string | null): Promise<void> {
  if (value === null) await db.runAsync('DELETE FROM sync_state WHERE key = ?', key);
  else
    await db.runAsync(
      'INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      value,
    );
}


// ---------- collecting local changes ----------

type Row = Record<string, unknown> & { uid: string; updated_at: number };

function strip(row: Row): Record<string, unknown> {
  const { uid: _uid, updated_at: _updated, ...data } = row;
  return data;
}

/** Local rows changed in (since, until], plus deletions, ready to push. */
export async function collectChanges(db: SyncDb, since: number, until: number, device: string): Promise<SyncRecord[]> {
  const out: SyncRecord[] = [];
  const add = (kind: Kind, rows: Row[]) => {
    for (const row of rows) out.push({ kind, uid: row.uid, data: strip(row), updated_at: row.updated_at, deleted: false });
  };
  const range = [since, until] as const;

  const placeholders = SYNCED_SETTINGS.map(() => '?').join(',');
  add(
    'setting',
    await db.getAllAsync<Row>(
      `SELECT key AS uid, value, updated_at FROM settings WHERE updated_at > ? AND updated_at <= ? AND key IN (${placeholders})`,
      ...range,
      ...SYNCED_SETTINGS,
    ),
  );
  add(
    'subject',
    await db.getAllAsync<Row>(
      'SELECT uid, title, game, exam_date, created_at, updated_at FROM subjects WHERE updated_at > ? AND updated_at <= ?',
      ...range,
    ),
  );
  add(
    'page',
    await db.getAllAsync<Row>(
      `SELECT p.uid, s.uid AS subject_uid, p.kind, p.label, p.position, p.text, p.keywords, p.question, p.qa, p.important,
              p.stage, p.due, p.studied_on, p.last_reviewed, p.reviews, p.lapses, p.created_at, p.media_path, p.explain, p.updated_at
       FROM pages p JOIN subjects s ON s.id = p.subject_id
       WHERE p.updated_at > ? AND p.updated_at <= ?`,
      ...range,
    ),
  );
  add(
    'recall',
    await db.getAllAsync<Row>(
      `SELECT s.uid, r.mode, r.pass, r.updated_at FROM recall_subjects r JOIN subjects s ON s.id = r.subject_id
       WHERE r.updated_at > ? AND r.updated_at <= ?`,
      ...range,
    ),
  );
  add(
    'xp',
    await db.getAllAsync<Row>('SELECT uid, day, amount, reason, updated_at FROM xp_log WHERE updated_at > ? AND updated_at <= ?', ...range),
  );
  // Each device sends its own study time per day; the totals are added up on read.
  const study = await db.getAllAsync<{ day: string; seconds: number; updated_at: number }>(
    'SELECT day, seconds, updated_at FROM study_log WHERE updated_at > ? AND updated_at <= ?',
    ...range,
  );
  for (const row of study) {
    out.push({
      kind: 'study',
      uid: `${row.day}|${device}`,
      data: { day: row.day, device, seconds: row.seconds },
      updated_at: row.updated_at,
      deleted: false,
    });
  }

  const gone = await db.getAllAsync<{ kind: Kind; uid: string; deleted_at: number }>(
    'SELECT kind, uid, deleted_at FROM sync_deleted WHERE deleted_at > ? AND deleted_at <= ?',
    ...range,
  );
  for (const g of gone) out.push({ kind: g.kind, uid: g.uid, data: null, updated_at: g.deleted_at, deleted: true });
  return out;
}

// ---------- applying pulled changes ----------

const ORDER: Kind[] = ['setting', 'subject', 'page', 'recall', 'xp', 'study'];

type ApplyResult = {
  /** Local files of pages that another device deleted (the caller removes them). */
  removedUris: string[];
  /** True when a synced setting changed, so the app reloads them. */
  settingsChanged: boolean;
};

async function deletedLocallyAfter(db: SyncDb, kind: Kind, uid: string, time: number): Promise<boolean> {
  const row = await db.getFirstAsync<{ deleted_at: number }>('SELECT deleted_at FROM sync_deleted WHERE kind = ? AND uid = ?', kind, uid);
  return !!row && row.deleted_at >= time;
}

/** A page's review progress: the part of a page that must never be lost in a sync. */
export type Progress = {
  stage: number;
  due: string | null;
  studied_on: string | null;
  last_reviewed: string | null;
  reviews: number;
  lapses: number;
};

/**
 * Whether `a` holds progress that `b` lacks: reviewed on a later day, or the same day but more
 * times, or studied when `b` was not. Then `a`'s review dates must win over `b`'s.
 */
export function moreProgress(a: Progress, b: Progress): boolean {
  const ar = a.last_reviewed ?? '';
  const br = b.last_reviewed ?? '';
  if (ar !== br) return ar > br;
  if (a.reviews !== b.reviews) return a.reviews > b.reviews;
  return !!a.studied_on && !b.studied_on;
}

/** A change time newer than both sides, so a merged page is sent again and wins on the server. */
function freshStamp(local: number, remote: number): number {
  // +1: always after the push that ran just before in the same sync, so the next push sends it.
  return Math.max(Date.now() + 1, local + 1, remote + 1);
}

/** Writes pulled records into the local database. Older versions never replace newer local edits. */
export async function applyRemote(db: SyncDb, records: SyncRecord[], device: string): Promise<ApplyResult> {
  const result: ApplyResult = { removedUris: [], settingsChanged: false };
  const live = records.filter((r) => !r.deleted && r.data);
  const dead = records.filter((r) => r.deleted);
  live.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));

  await db.withTransactionAsync(async () => {
    for (const r of live) {
      const d = r.data as Record<string, any>;
      if (await deletedLocallyAfter(db, r.kind, r.uid, r.updated_at)) continue;

      if (r.kind === 'setting') {
        if (!SYNCED_SETTINGS.includes(r.uid)) continue;
        const local = await db.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM settings WHERE key = ?', r.uid);
        if (local && local.updated_at >= r.updated_at) continue;
        await db.runAsync(
          `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
           ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
          r.uid,
          String(d.value),
          r.updated_at,
        );
        result.settingsChanged = true;
      } else if (r.kind === 'subject') {
        const local = await db.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM subjects WHERE uid = ?', r.uid);
        if (local && local.updated_at >= r.updated_at) continue;
        if (local)
          await db.runAsync(
            'UPDATE subjects SET title = ?, game = ?, exam_date = ?, updated_at = ? WHERE uid = ?',
            d.title,
            d.game,
            d.exam_date ?? '',
            r.updated_at,
            r.uid,
          );
        else
          await db.runAsync(
            'INSERT INTO subjects (uid, title, game, exam_date, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
            r.uid,
            d.title,
            d.game,
            d.exam_date ?? '',
            d.created_at,
            r.updated_at,
          );
      } else if (r.kind === 'page') {
        const subject = await db.getFirstAsync<{ id: number }>('SELECT id FROM subjects WHERE uid = ?', d.subject_uid);
        if (!subject) continue;
        const local = await db.getFirstAsync<Progress & { updated_at: number }>(
          'SELECT stage, due, studied_on, last_reviewed, reviews, lapses, updated_at FROM pages WHERE uid = ?',
          r.uid,
        );
        const remote: Progress = {
          stage: d.stage ?? 0,
          due: d.due ?? null,
          studied_on: d.studied_on ?? null,
          last_reviewed: d.last_reviewed ?? null,
          reviews: d.reviews ?? 0,
          lapses: d.lapses ?? 0,
        };
        // The text and notes go by the newer edit, but review progress is never lost to an edit
        // made on another device: the side that was studied or reviewed further keeps its dates.
        let progress = remote;
        let updatedAt = r.updated_at;
        if (local) {
          const keepLocal = moreProgress(local, remote);
          if (local.updated_at >= r.updated_at && !moreProgress(remote, local)) continue;
          if (local.updated_at >= r.updated_at) {
            // This device's edit is newer, the other device's progress is further: keep this text, take that progress.
            await db.runAsync(
              `UPDATE pages SET stage = ?, due = ?, studied_on = ?, last_reviewed = ?, reviews = ?, lapses = ?, updated_at = ? WHERE uid = ?`,
              remote.stage,
              remote.due,
              remote.studied_on,
              remote.last_reviewed,
              remote.reviews,
              remote.lapses,
              freshStamp(local.updated_at, r.updated_at),
              r.uid,
            );
            continue;
          }
          if (keepLocal) {
            // The other device's edit is newer, this device's progress is further: take that text, keep this progress,
            // and stamp the result as a new change so it is sent back and wins on the server.
            progress = local;
            updatedAt = freshStamp(local.updated_at, r.updated_at);
          }
        }
        const values = [
          subject.id,
          d.kind,
          d.label,
          d.position,
          d.text ?? '',
          d.keywords ?? '',
          d.question ?? '',
          d.qa ?? 0,
          d.important ?? 0,
          progress.stage,
          progress.due,
          progress.studied_on,
          progress.last_reviewed,
          progress.reviews,
          progress.lapses,
          d.media_path ?? '',
          d.explain ?? '',
          updatedAt,
        ];
        if (local)
          await db.runAsync(
            `UPDATE pages SET subject_id = ?, kind = ?, label = ?, position = ?, text = ?, keywords = ?, question = ?, qa = ?,
               important = ?, stage = ?, due = ?, studied_on = ?, last_reviewed = ?, reviews = ?, lapses = ?, media_path = ?,
               explain = ?, updated_at = ? WHERE uid = ?`,
            ...values,
            r.uid,
          );
        else
          await db.runAsync(
            `INSERT INTO pages (subject_id, kind, label, position, text, keywords, question, qa, important, stage, due,
               studied_on, last_reviewed, reviews, lapses, media_path, explain, updated_at, uid, uri, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?)`,
            ...values,
            r.uid,
            d.created_at,
          );
      } else if (r.kind === 'recall') {
        const subject = await db.getFirstAsync<{ id: number }>('SELECT id FROM subjects WHERE uid = ?', r.uid);
        if (!subject) continue;
        const local = await db.getFirstAsync<{ updated_at: number }>('SELECT updated_at FROM recall_subjects WHERE subject_id = ?', subject.id);
        if (local && local.updated_at >= r.updated_at) continue;
        await db.runAsync(
          `INSERT INTO recall_subjects (subject_id, mode, pass, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(subject_id) DO UPDATE SET mode = excluded.mode, pass = excluded.pass, updated_at = excluded.updated_at`,
          subject.id,
          d.mode,
          d.pass ?? null,
          r.updated_at,
        );
      } else if (r.kind === 'xp') {
        await db.runAsync(
          'INSERT OR IGNORE INTO xp_log (uid, day, amount, reason, updated_at) VALUES (?, ?, ?, ?, ?)',
          r.uid,
          d.day,
          d.amount,
          d.reason,
          r.updated_at,
        );
      } else if (r.kind === 'study') {
        if (d.device === device) continue;
        await db.runAsync(
          `INSERT INTO study_remote (day, device, seconds) VALUES (?, ?, ?)
           ON CONFLICT(day, device) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)`,
          d.day,
          d.device,
          d.seconds,
        );
      }
    }

    // Deletions: pages first, then whole subjects. An edit made after the deletion keeps the row.
    dead.sort((a, b) => (a.kind === 'page' ? 0 : 1) - (b.kind === 'page' ? 0 : 1));
    for (const r of dead) {
      if (r.kind === 'page') {
        const local = await db.getFirstAsync<{ id: number; uri: string; updated_at: number }>(
          'SELECT id, uri, updated_at FROM pages WHERE uid = ?',
          r.uid,
        );
        if (!local || local.updated_at > r.updated_at) continue;
        if (local.uri) result.removedUris.push(local.uri);
        await db.runAsync('DELETE FROM pages WHERE id = ?', local.id);
      } else if (r.kind === 'subject') {
        const local = await db.getFirstAsync<{ id: number; updated_at: number }>('SELECT id, updated_at FROM subjects WHERE uid = ?', r.uid);
        if (!local || local.updated_at > r.updated_at) continue;
        const pages = await db.getAllAsync<{ uri: string }>("SELECT uri FROM pages WHERE subject_id = ? AND uri != ''", local.id);
        result.removedUris.push(...pages.map((p) => p.uri));
        await db.runAsync('DELETE FROM pages WHERE subject_id = ?', local.id);
        await db.runAsync('DELETE FROM recall_subjects WHERE subject_id = ?', local.id);
        await db.runAsync('DELETE FROM subjects WHERE id = ?', local.id);
      }
    }
  });
  return result;
}

// ---------- the whole round trip ----------

const PUSH_BATCH = 200;
/** Re-read a little of the past on each pull, in case two saves landed at the same moment. */
const PULL_OVERLAP_MS = 60_000;

export type SyncReport = {
  pushed: number;
  pulled: number;
  settingsChanged: boolean;
  removedUris: string[];
  /** Photos that could not be uploaded or downloaded this time; tried again next sync. */
  mediaErrors: number;
};

/**
 * One sync. `user` is the signed-in account; if it differs from the last one on
 * this device, everything local is sent again to the new account.
 */
export async function runSync(db: SyncDb, remote: Remote, user: string, device: string): Promise<SyncReport> {
  const report: SyncReport = { pushed: 0, pulled: 0, settingsChanged: false, removedUris: [], mediaErrors: 0 };
  if ((await getSyncState(db, 'user')) !== user) {
    await setSyncState(db, 'user', user);
    await setSyncState(db, 'last_push', '0');
    await setSyncState(db, 'last_pull', null);
  }

  // 1. Photos and PDFs go to storage first, so the page record can point at them.
  const toUpload = await db.getAllAsync<{ id: number; uid: string; uri: string; kind: string }>(
    "SELECT id, uid, uri, kind FROM pages WHERE media_path = '' AND uri != '' AND kind != 'text'",
  );
  for (const p of toUpload) {
    try {
      // All pages of one PDF share its file: upload it once and let the other pages point at it.
      const same = await db.getFirstAsync<{ media_path: string }>(
        "SELECT media_path FROM pages WHERE uri = ? AND media_path != '' LIMIT 1",
        p.uri,
      );
      const path = same?.media_path || (await remote.uploadMedia(p.uid, await resolveMedia(db, p.uri), p.kind));
      await db.runAsync('UPDATE pages SET media_path = ? WHERE id = ?', path, p.id);
    } catch {
      report.mediaErrors++;
    }
  }

  // 2. Push what changed here.
  const lastPush = Number((await getSyncState(db, 'last_push')) ?? '0');
  const until = Date.now();
  const changes = await collectChanges(db, lastPush, until, device);
  for (let i = 0; i < changes.length; i += PUSH_BATCH) await remote.push(changes.slice(i, i + PUSH_BATCH));
  await setSyncState(db, 'last_push', String(until));
  report.pushed = changes.length;

  // 2b. Deleted pages: remove their photos/PDFs from storage, unless another page still uses the same file.
  const gone = await db.getAllAsync<{ uid: string; media_path: string }>(
    "SELECT uid, media_path FROM sync_deleted WHERE kind = 'page' AND media_path != ''",
  );
  if (gone.length) {
    const paths: string[] = [];
    for (const g of gone) {
      const used = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE media_path = ?', g.media_path);
      if (!used?.n && !paths.includes(g.media_path)) paths.push(g.media_path);
    }
    try {
      if (paths.length) await remote.removeMedia(paths);
      for (const g of gone) await db.runAsync("UPDATE sync_deleted SET media_path = '' WHERE kind = 'page' AND uid = ?", g.uid);
    } catch {
      report.mediaErrors++;
    }
  }

  // 3. Pull what changed elsewhere.
  const lastPull = await getSyncState(db, 'last_pull');
  const since = lastPull ? new Date(new Date(lastPull).getTime() - PULL_OVERLAP_MS).toISOString() : null;
  const pulled = await remote.pull(since);
  if (pulled.length) {
    const applied = await applyRemote(db, pulled, device);
    report.settingsChanged = applied.settingsChanged;
    report.removedUris = applied.removedUris;
    const newest = pulled.reduce((max, r) => (r.server_ts > max ? r.server_ts : max), lastPull ?? '');
    await setSyncState(db, 'last_pull', newest);
  }
  report.pulled = pulled.length;

  // 3b. Pages merged just now (this device's review progress kept next to another device's newer edit)
  // are new changes: send them at once, so the server, and then the other devices, keep both.
  const after = Date.now() + 2;
  const merged = (await collectChanges(db, until, after, device)).filter((r) => r.kind === 'page');
  if (merged.length) {
    for (let i = 0; i < merged.length; i += PUSH_BATCH) await remote.push(merged.slice(i, i + PUSH_BATCH));
    report.pushed += merged.length;
  }

  // 4. Fetch photos for pages that came from another device.
  const toDownload = await db.getAllAsync<{ id: number; media_path: string; kind: string }>(
    "SELECT id, media_path, kind FROM pages WHERE media_path != '' AND uri = ''",
  );
  for (const p of toDownload) {
    try {
      // On the web the file comes back inline and is kept once, out of the page row.
      // A file shared by several pages (one PDF) is downloaded once.
      const have = await db.getFirstAsync<{ uri: string }>(
        "SELECT uri FROM pages WHERE media_path = ? AND uri != '' LIMIT 1",
        p.media_path,
      );
      const uri = have?.uri || (await storeInline(db, await remote.downloadMedia(p.media_path, p.kind)));
      // The file path is local to this device, so this is not an edit to send back.
      await db.runAsync('UPDATE pages SET uri = ? WHERE id = ?', uri, p.id);
    } catch {
      report.mediaErrors++;
    }
  }
  // Files of pages that another device deleted.
  if (report.removedUris.length) await dropUnusedMedia(db);
  return report;
}

/** Clears everything on this device (after signing out), so the next person starts fresh. */
export async function wipeLocalData(db: SyncDb): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const table of ['recall_log', 'recall_subjects', 'pages', 'subjects', 'xp_log', 'study_log', 'study_remote', 'sync_deleted', 'sync_state']) {
      await db.runAsync(`DELETE FROM ${table}`);
    }
    await db.execAsync('DELETE FROM media_blobs').catch(() => {});
    await db.execAsync('DELETE FROM pdf_parts').catch(() => {});
    await db.runAsync("DELETE FROM settings WHERE key != 'deviceId'");
  });
}
