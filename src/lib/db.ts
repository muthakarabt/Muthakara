import type { SQLiteDatabase } from 'expo-sqlite';

import type { ClaudeModel } from '@/lib/claude';
import { DEFAULT_PASS, type RecallMode } from '@/lib/recall';
import { addDays, afterReview, afterStudy, capForExam, todayStr, type Grade } from '@/lib/srs';
import { dropUnusedMedia, migrateMedia, storeInline } from '@/lib/media-store';
import { migrateSync } from '@/lib/sync';
import { takeTurns } from '@/lib/turns';

export const DATABASE_NAME = 'muthakara.db';

/** 'read': the author's text with its commentary, kept to read and understand: never studied, reviewed or tested. */
export type PageKind = 'image' | 'pdf' | 'text' | 'read';
/** Leaves out the pages kept only to read. */
const STUDIED = "p.kind <> 'read'";

export type Profile = 'university' | 'school' | 'self';

export type Subject = {
  id: number;
  title: string;
  /** Old test-style choice, kept for sync; every subject is now tested with the hint ladder. */
  game: string;
  /** The exam day (YYYY-MM-DD), or '' when none is set. */
  exam_date: string;
  created_at: string;
};

export type SubjectSummary = Subject & {
  total: number;
  fresh: number;
  due: number;
};

export type Page = {
  id: number;
  subject_id: number;
  kind: PageKind;
  uri: string;
  label: string;
  position: number;
  /** The passage to memorise (read from the photo or typed). Empty when the card is just a photo/PDF page. */
  text: string;
  keywords: string;
  question: string;
  /** 1 = a question card: `question` is asked and `text` is its answer. */
  qa: number;
  /** 1 = the teacher stressed this part: studied first and reviewed more often. */
  important: number;
  /** The commentator's explanation of the author's text on a 'read' page. */
  explain: string;
  stage: number;
  due: string | null;
  studied_on: string | null;
  last_reviewed: string | null;
  reviews: number;
  lapses: number;
  created_at: string;
};

export type PageWithSubject = Page & {
  subject_title: string;
  subject_game: string;
  subject_exam?: string;
  /** 'verbatim' subjects (duas, Quran, poetry) are learnt by repetition only: no key words or questions. */
  subject_mode?: RecallMode;
};

export type Language = 'ar' | 'en';

export type Settings = {
  name: string;
  language: Language;
  gender: 'm' | 'f';
  profile: Profile;
  onboarded: boolean;
  dailyMinutes: number;
  answerSeconds: number;
  /** How many times the passage is read aloud before the last look. */
  listenRepeats: number;
  /** Speed of read-aloud voices: 0.75 slower, 1 normal, 1.25 faster. */
  listenSpeed: number;
  reminderEnabled: boolean;
  reminderHour: number;
  reminderMinute: number;
  sound: boolean;
  /** Web: the home screen already suggested adding the calendar reminder. */
  reminderPrompted: boolean;
  /** Use the app's built-in AI (Claude) to read photos and write questions. */
  aiCloud: boolean;
  /** The one-time note about the free AI uses was shown to this account. */
  aiWelcomeSeen: boolean;
  /** The "how to use the app" screen was shown once (it opens first, behind a flag). */
  guideSeen: boolean;
  /** Random id for the built-in AI's daily allowance; not linked to the person. */
  deviceId: string;
  /** Which Claude model reads photos and writes questions when the key is an Anthropic one. */
  aiModel: ClaudeModel;
  /** Access code for the Claude helper (checked by the Netlify Function; not the API key). */
  aiCode: string;
  /** Study timer: a break after this many minutes of studying. */
  breaksEnabled: boolean;
  focusMinutes: number;
  breakMinutes: number;
};

export const DEFAULT_SETTINGS: Settings = {
  name: '',
  language: 'ar',
  gender: 'm',
  profile: 'university',
  onboarded: false,
  dailyMinutes: 15,
  answerSeconds: 60,
  listenRepeats: 2,
  listenSpeed: 1,
  reminderEnabled: true,
  reminderHour: 19,
  reminderMinute: 0,
  sound: true,
  reminderPrompted: false,
  aiCloud: true,
  aiWelcomeSeen: false,
  guideSeen: false,
  deviceId: '',
  aiModel: 'claude-opus-5-5',
  aiCode: '',
  breaksEnabled: true,
  focusMinutes: 30,
  breakMinutes: 10,
};

const SCHEMA_VERSION = 5;

export async function migrate(db: SQLiteDatabase): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const version = row?.user_version ?? 0;
  // Write-to-memorise settings live in their own table, created outside the version
  // ladder so it does not clash with other schema changes.
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS recall_subjects (
      subject_id INTEGER PRIMARY KEY REFERENCES subjects(id) ON DELETE CASCADE,
      mode TEXT NOT NULL DEFAULT 'verbatim',
      pass INTEGER
    );
    CREATE TABLE IF NOT EXISTS recall_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      page_id INTEGER NOT NULL REFERENCES pages(id) ON DELETE CASCADE,
      day TEXT NOT NULL,
      line TEXT NOT NULL,
      typed TEXT NOT NULL,
      mode TEXT NOT NULL,
      local_percent INTEGER NOT NULL,
      ai_correct INTEGER,
      ai_percent INTEGER,
      final_percent INTEGER NOT NULL
    );
  `);
  // One transaction: if the app closes half way, nothing is applied and the next
  // launch starts over, instead of failing on a column that was already added.
  if (version < SCHEMA_VERSION) await db.withTransactionAsync(() => migrateVersions(db, version));
  // Cloud sync columns and triggers; added outside the version ladder like the recall tables.
  await migrateSync(db);
  // Web: photos and PDFs kept once, out of the page rows.
  await migrateMedia(db);
}

async function migrateVersions(db: SQLiteDatabase, version: number): Promise<void> {
  if (version < 1) {
    await db.execAsync(`
      CREATE TABLE IF NOT EXISTS subjects (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS pages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
        kind TEXT NOT NULL,
        uri TEXT NOT NULL,
        label TEXT NOT NULL,
        position INTEGER NOT NULL,
        keywords TEXT NOT NULL DEFAULT '',
        question TEXT NOT NULL DEFAULT '',
        stage INTEGER NOT NULL DEFAULT 0,
        due TEXT,
        studied_on TEXT,
        last_reviewed TEXT,
        reviews INTEGER NOT NULL DEFAULT 0,
        lapses INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS pages_due ON pages(due);
      CREATE INDEX IF NOT EXISTS pages_subject ON pages(subject_id, position);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS xp_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        day TEXT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS study_log (
        day TEXT PRIMARY KEY,
        seconds INTEGER NOT NULL DEFAULT 0
      );
    `);
  }
  if (version < 2) {
    await db.execAsync(`
      ALTER TABLE subjects ADD COLUMN game TEXT NOT NULL DEFAULT 'mix';
      ALTER TABLE pages ADD COLUMN text TEXT NOT NULL DEFAULT '';
    `);
  }
  if (version < 3) {
    await db.execAsync(`
      ALTER TABLE pages ADD COLUMN qa INTEGER NOT NULL DEFAULT 0;
      ALTER TABLE pages ADD COLUMN important INTEGER NOT NULL DEFAULT 0;
    `);
  }
  if (version < 4) {
    await db.execAsync(`ALTER TABLE subjects ADD COLUMN exam_date TEXT NOT NULL DEFAULT '';`);
  }
  if (version < 5) {
    // Matching was removed: those subjects become "mixed".
    await db.execAsync(`UPDATE subjects SET game = 'mix' WHERE game = 'match';`);
  }
  await db.execAsync(`PRAGMA user_version = ${SCHEMA_VERSION}`);
}

// ---------- write to memorise ----------


export type RecallPrefs = { mode: RecallMode; pass: number };

/** 'verbatim' (word for word) unless the subject was switched to 'meaning'; pass bar defaults by mode. */
export async function getRecallPrefs(db: SQLiteDatabase, subjectId: number): Promise<RecallPrefs> {
  const row = await db.getFirstAsync<{ mode: string; pass: number | null }>(
    'SELECT mode, pass FROM recall_subjects WHERE subject_id = ?',
    subjectId,
  );
  const mode: RecallMode = row?.mode === 'meaning' ? 'meaning' : 'verbatim';
  return { mode, pass: row?.pass ?? DEFAULT_PASS[mode] };
}

/** Changing the mode resets the pass bar to that mode's default. */
export async function setRecallPrefs(db: SQLiteDatabase, subjectId: number, prefs: { mode: RecallMode; pass?: number }): Promise<void> {
  await db.runAsync(
    `INSERT INTO recall_subjects (subject_id, mode, pass) VALUES (?, ?, ?)
     ON CONFLICT(subject_id) DO UPDATE SET mode = excluded.mode, pass = excluded.pass`,
    subjectId,
    prefs.mode,
    prefs.pass ?? null,
  );
}

/** Every checked attempt, with Claude's verdict when one was asked, so scoring can be audited and tuned. */
export async function logRecall(
  db: SQLiteDatabase,
  entry: {
    pageId: number;
    line: string;
    typed: string;
    mode: RecallMode;
    localPercent: number;
    ai: { correct: boolean; percent: number } | null;
    finalPercent: number;
  },
  today = todayStr(),
): Promise<void> {
  await db.runAsync(
    `INSERT INTO recall_log (page_id, day, line, typed, mode, local_percent, ai_correct, ai_percent, final_percent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    entry.pageId,
    today,
    entry.line,
    entry.typed,
    entry.mode,
    entry.localPercent,
    entry.ai ? (entry.ai.correct ? 1 : 0) : null,
    entry.ai ? entry.ai.percent : null,
    entry.finalPercent,
  );
}

// ---------- settings ----------

export async function getSettings(db: SQLiteDatabase): Promise<Settings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings');
  // Older versions could keep a personal AI key here. AI now runs only on the server, so remove it.
  if (rows.some((r) => r.key === 'aiKey')) await db.runAsync("DELETE FROM settings WHERE key = 'aiKey'");
  const stored = Object.fromEntries(rows.filter((r) => r.key !== 'aiKey').map((r) => [r.key, JSON.parse(r.value)]));
  // The AI switch left the settings screen (owner's call, 12 Dec): AI reading is always on,
  // also for anyone who had switched it off before.
  return { ...DEFAULT_SETTINGS, ...stored, aiCloud: true };
}

export async function saveSettings(db: SQLiteDatabase, patch: Partial<Settings>): Promise<void> {
  for (const [key, value] of Object.entries(patch)) {
    await db.runAsync(
      'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      key,
      JSON.stringify(value),
    );
  }
}

// ---------- subjects ----------

export async function listSubjects(db: SQLiteDatabase, today = todayStr()): Promise<SubjectSummary[]> {
  return db.getAllAsync<SubjectSummary>(
    `SELECT s.*,
       COUNT(p.id) AS total,
       COALESCE(SUM(CASE WHEN p.studied_on IS NULL THEN 1 ELSE 0 END), 0) AS fresh,
       COALESCE(SUM(CASE WHEN p.due IS NOT NULL AND p.due <= ? THEN 1 ELSE 0 END), 0) AS due
     FROM subjects s LEFT JOIN pages p ON p.subject_id = s.id
     GROUP BY s.id ORDER BY s.created_at DESC`,
    today,
  );
}

export async function getSubject(db: SQLiteDatabase, id: number): Promise<Subject | null> {
  return db.getFirstAsync<Subject>('SELECT * FROM subjects WHERE id = ?', id);
}

export async function createSubject(db: SQLiteDatabase, title: string): Promise<number> {
  const res = await db.runAsync(
    'INSERT INTO subjects (title, game, created_at) VALUES (?, ?, ?)',
    title.trim(),
    'ladder',
    new Date().toISOString(),
  );
  return res.lastInsertRowId;
}

export async function renameSubject(db: SQLiteDatabase, id: number, title: string): Promise<void> {
  await db.runAsync('UPDATE subjects SET title = ? WHERE id = ?', title.trim(), id);
}

export async function setSubjectExam(db: SQLiteDatabase, id: number, examDate: string): Promise<void> {
  await db.runAsync('UPDATE subjects SET exam_date = ? WHERE id = ?', examDate, id);
}

/** Subjects with an exam today or later, soonest first. */
export async function upcomingExams(db: SQLiteDatabase, today = todayStr()): Promise<Subject[]> {
  return db.getAllAsync<Subject>(
    "SELECT * FROM subjects WHERE exam_date != '' AND exam_date >= ? ORDER BY exam_date",
    today,
  );
}

/**
 * Everything in a subject for an exam cram: the parts the teacher stressed
 * first, then the ones forgotten most or learned least, new parts last.
 */
export async function examPages(db: SQLiteDatabase, subjectId: number): Promise<PageWithSubject[]> {
  return db.getAllAsync<PageWithSubject>(
    `SELECT p.*, s.title AS subject_title, s.game AS subject_game, COALESCE((SELECT r.mode FROM recall_subjects r WHERE r.subject_id = s.id), 'meaning') AS subject_mode, s.exam_date AS subject_exam
     FROM pages p JOIN subjects s ON s.id = p.subject_id
     WHERE p.subject_id = ? AND ${STUDIED}
     ORDER BY p.important DESC, (p.studied_on IS NULL), p.lapses DESC, p.stage, p.position`,
    subjectId,
  );
}

/** The subject row and all its page rows, so a delete can be undone right after. */
export async function getSubjectSnapshot(
  db: SQLiteDatabase,
  id: number,
): Promise<{ subject: Record<string, unknown>; pages: Record<string, unknown>[] } | null> {
  const subject = await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM subjects WHERE id = ?', id);
  if (!subject) return null;
  const pages = await db.getAllAsync<Record<string, unknown>>('SELECT * FROM pages WHERE subject_id = ?', id);
  return { subject, pages };
}

/** Puts back a subject and its pages, with their old ids. */
export async function restoreSubjectSnapshot(
  db: SQLiteDatabase,
  snap: { subject: Record<string, unknown>; pages: Record<string, unknown>[] },
): Promise<void> {
  await db.withTransactionAsync(async () => {
    await restoreRow(db, 'subjects', snap.subject);
    for (const p of snap.pages) await restoreRow(db, 'pages', p);
  });
}

async function restoreRow(db: SQLiteDatabase, table: 'subjects' | 'pages', row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  const marks = cols.map(() => '?').join(', ');
  await db.runAsync(
    `INSERT OR REPLACE INTO ${table} (${cols.join(', ')}) VALUES (${marks})`,
    ...(cols.map((k) => row[k]) as (string | number | null)[]),
  );
}

export async function deleteSubject(db: SQLiteDatabase, id: number): Promise<string[]> {
  const uris = await db.getAllAsync<{ uri: string }>(
    'SELECT DISTINCT uri FROM pages WHERE subject_id = ?',
    id,
  );
  await db.runAsync('DELETE FROM pages WHERE subject_id = ?', id);
  await db.runAsync('DELETE FROM subjects WHERE id = ?', id);
  await dropUnusedMedia(db);
  return uris.map((u) => u.uri);
}

// ---------- pages ----------

export type NewPage = {
  kind: PageKind;
  uri: string;
  label: string;
  text?: string;
  /** Key words written by the Claude helper. */
  keywords?: string;
  /** For question cards. */
  question?: string;
  qa?: boolean;
  important?: boolean;
  explain?: string;
};

export async function addPages(db: SQLiteDatabase, subjectId: number, pages: NewPage[]): Promise<void> {
  if (pages.length === 0) return;
  const row = await db.getFirstAsync<{ max: number | null }>(
    'SELECT MAX(position) AS max FROM pages WHERE subject_id = ?',
    subjectId,
  );
  let position = (row?.max ?? 0) + 1;
  const now = new Date().toISOString();
  await db.withTransactionAsync(async () => {
    // Web: a photo or PDF is kept once and the pages refer to it (all pages of one PDF share it).
    const refs = new Map<string, string>();
    for (const p of pages) {
      if (p.uri && !refs.has(p.uri)) refs.set(p.uri, await storeInline(db, p.uri));
    }
    for (const p of pages) {
      await db.runAsync(
        'INSERT INTO pages (subject_id, kind, uri, label, position, text, keywords, question, qa, important, explain, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        subjectId,
        p.kind,
        refs.get(p.uri) ?? p.uri,
        p.label,
        position++,
        p.text ?? '',
        p.keywords ?? '',
        p.question ?? '',
        p.qa ? 1 : 0,
        p.important ? 1 : 0,
        p.explain ?? '',
        now,
      );
    }
  });
}

export async function listPages(db: SQLiteDatabase, subjectId: number): Promise<Page[]> {
  return db.getAllAsync<Page>('SELECT * FROM pages WHERE subject_id = ? ORDER BY position', subjectId);
}

export async function countPages(db: SQLiteDatabase, subjectId: number): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM pages WHERE subject_id = ?',
    subjectId,
  );
  return row?.n ?? 0;
}

export async function getPage(db: SQLiteDatabase, id: number): Promise<PageWithSubject | null> {
  return db.getFirstAsync<PageWithSubject>(
    `SELECT p.*, s.title AS subject_title, s.game AS subject_game, COALESCE((SELECT r.mode FROM recall_subjects r WHERE r.subject_id = s.id), 'meaning') AS subject_mode FROM pages p JOIN subjects s ON s.id = p.subject_id WHERE p.id = ?`,
    id,
  );
}

export async function updatePageNotes(
  db: SQLiteDatabase,
  id: number,
  notes: { keywords: string; question: string; label?: string; text?: string },
): Promise<void> {
  if (notes.text !== undefined) {
    await db.runAsync('UPDATE pages SET text = ? WHERE id = ?', notes.text, id);
  }
  if (notes.label !== undefined) {
    await db.runAsync(
      'UPDATE pages SET keywords = ?, question = ?, label = ? WHERE id = ?',
      notes.keywords,
      notes.question,
      notes.label,
      id,
    );
  } else {
    await db.runAsync('UPDATE pages SET keywords = ?, question = ? WHERE id = ?', notes.keywords, notes.question, id);
  }
}

/** The full row of a page, so a delete can be undone right after. */
export async function getPageRow(db: SQLiteDatabase, id: number): Promise<Record<string, unknown> | null> {
  return (await db.getFirstAsync<Record<string, unknown>>('SELECT * FROM pages WHERE id = ?', id)) ?? null;
}

/** Puts back a page row saved by getPageRow, with its old id. */
export async function restorePageRow(db: SQLiteDatabase, row: Record<string, unknown>): Promise<void> {
  const cols = Object.keys(row);
  const marks = cols.map(() => '?').join(', ');
  await db.runAsync(
    `INSERT OR REPLACE INTO pages (${cols.join(', ')}) VALUES (${marks})`,
    ...(cols.map((k) => row[k]) as (string | number | null)[]),
  );
}

/** Deletes the page; returns its file uri if no other page still uses that file. */
export async function deletePage(db: SQLiteDatabase, id: number): Promise<string | null> {
  const page = await db.getFirstAsync<{ uri: string }>('SELECT uri FROM pages WHERE id = ?', id);
  if (!page) return null;
  await db.runAsync('DELETE FROM pages WHERE id = ?', id);
  await dropUnusedMedia(db);
  const others = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE uri = ?', page.uri);
  return (others?.n ?? 0) === 0 ? page.uri : null;
}

/** Page rows as they are, so a delete of several parts can be undone right after. */
export async function getPagesSnapshot(db: SQLiteDatabase, ids: number[]): Promise<Record<string, unknown>[]> {
  if (!ids.length) return [];
  return db.getAllAsync<Record<string, unknown>>(
    `SELECT * FROM pages WHERE id IN (${ids.map(() => '?').join(', ')})`,
    ...ids,
  );
}

/** Puts back page rows taken by getPagesSnapshot, with their old ids. */
export async function restorePages(db: SQLiteDatabase, rows: Record<string, unknown>[]): Promise<void> {
  await db.withTransactionAsync(async () => {
    for (const p of rows) await restoreRow(db, 'pages', p);
  });
}

/** Deletes several pages; returns the file uris no other page still uses. */
export async function deletePages(db: SQLiteDatabase, ids: number[]): Promise<string[]> {
  if (!ids.length) return [];
  const marks = ids.map(() => '?').join(', ');
  const uris = await db.getAllAsync<{ uri: string }>(`SELECT DISTINCT uri FROM pages WHERE id IN (${marks})`, ...ids);
  await db.runAsync(`DELETE FROM pages WHERE id IN (${marks})`, ...ids);
  await dropUnusedMedia(db);
  const unused: string[] = [];
  for (const { uri } of uris) {
    if (!uri) continue;
    const others = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE uri = ?', uri);
    if ((others?.n ?? 0) === 0) unused.push(uri);
  }
  return unused;
}

export async function setPageImportant(db: SQLiteDatabase, id: number, important: boolean): Promise<void> {
  await db.runAsync('UPDATE pages SET important = ? WHERE id = ?', important ? 1 : 0, id);
}

export async function resetPage(db: SQLiteDatabase, id: number): Promise<void> {
  await db.runAsync(
    'UPDATE pages SET stage = 0, due = NULL, studied_on = NULL, last_reviewed = NULL, reviews = 0, lapses = 0 WHERE id = ?',
    id,
  );
}

// ---------- study & review ----------

export async function studiedTodayCount(db: SQLiteDatabase, today = todayStr()): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE studied_on = ?', today);
  return row?.n ?? 0;
}

/**
 * New (never studied) pages in study order, optionally for one subject.
 * Across all subjects they take turns, one part from each in a row, and the subject that starts
 * changes every day, so no subject waits until another is finished.
 */
export async function nextNewPages(
  db: SQLiteDatabase,
  limit: number,
  subjectId?: number,
  today = todayStr(),
): Promise<PageWithSubject[]> {
  if (limit <= 0) return [];
  const where = subjectId ? 'AND p.subject_id = ?' : '';
  const params: (number | string)[] = subjectId ? [subjectId, limit] : [];
  const rows = await db.getAllAsync<PageWithSubject>(
    `SELECT p.*, s.title AS subject_title, s.game AS subject_game, COALESCE((SELECT r.mode FROM recall_subjects r WHERE r.subject_id = s.id), 'meaning') AS subject_mode FROM pages p JOIN subjects s ON s.id = p.subject_id
     WHERE p.studied_on IS NULL AND ${STUDIED} ${where}
     ORDER BY s.created_at, s.id, p.important DESC, p.position${subjectId ? ' LIMIT ?' : ''}`,
    ...params,
  );
  return subjectId ? rows : takeTurns(rows, limit, today);
}

export async function countNewPages(db: SQLiteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM pages WHERE studied_on IS NULL AND kind <> 'read'");
  return row?.n ?? 0;
}

/**
 * Brings reviews forward for subjects with an exam coming: a review planned after the exam, or
 * further apart than the exam rhythm allows, moves earlier, as it would at its next review.
 * Done when the due list is read, so it uses the exam date the student settled on (the date is
 * changed a day at a time) and never moves a review later.
 */
export async function pullForExams(db: SQLiteDatabase, today = todayStr()): Promise<void> {
  const pages = await db.getAllAsync<{ id: number; due: string; exam_date: string }>(
    `SELECT p.id, p.due, s.exam_date FROM pages p JOIN subjects s ON s.id = p.subject_id
     WHERE p.due IS NOT NULL AND p.due > ? AND s.exam_date >= ?`,
    today,
    today,
  );
  for (const p of pages) {
    const due = capForExam(p.due, today, p.exam_date);
    if (due !== p.due) await db.runAsync('UPDATE pages SET due = ? WHERE id = ?', due, p.id);
  }
}

export async function duePages(db: SQLiteDatabase, today = todayStr(), subjectId?: number): Promise<PageWithSubject[]> {
  await pullForExams(db, today);
  const where = subjectId ? 'AND p.subject_id = ?' : '';
  const params: (number | string)[] = subjectId ? [today, subjectId] : [today];
  return db.getAllAsync<PageWithSubject>(
    `SELECT p.*, s.title AS subject_title, s.game AS subject_game, COALESCE((SELECT r.mode FROM recall_subjects r WHERE r.subject_id = s.id), 'meaning') AS subject_mode, s.exam_date AS subject_exam
     FROM pages p JOIN subjects s ON s.id = p.subject_id
     WHERE p.due IS NOT NULL AND p.due <= ? AND ${STUDIED} ${where}
     ORDER BY p.important DESC, p.due, s.created_at, p.position`,
    ...params,
  );
}

/** What the reminders need to know: the earliest due date, new parts waiting, and whether today is done. */
export async function reminderState(
  db: SQLiteDatabase,
  today = todayStr(),
): Promise<{ firstDue: string | null; hasNew: boolean; todayOpen: boolean }> {
  const row = await db.getFirstAsync<{ first: string | null; fresh: number; studied: number }>(
    `SELECT MIN(CASE WHEN due IS NOT NULL AND studied_on IS NOT NULL THEN due END) AS first,
       SUM(CASE WHEN studied_on IS NULL THEN 1 ELSE 0 END) AS fresh,
       SUM(CASE WHEN studied_on = ? THEN 1 ELSE 0 END) AS studied
     FROM pages WHERE kind <> 'read'`,
    today,
  );
  const firstDue = row?.first ?? null;
  const hasNew = (row?.fresh ?? 0) > 0;
  return { firstDue, hasNew, todayOpen: (firstDue !== null && firstDue <= today) || (hasNew && !(row?.studied ?? 0)) };
}

/** Parts reviewed today (each counted once). */
export async function reviewedTodayCount(db: SQLiteDatabase, today = todayStr()): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages WHERE last_reviewed = ?', today);
  return row?.n ?? 0;
}

export async function markStudied(db: SQLiteDatabase, id: number, today = todayStr()): Promise<void> {
  const sub = await db.getFirstAsync<{ exam_date: string }>(
    'SELECT s.exam_date FROM pages p JOIN subjects s ON s.id = p.subject_id WHERE p.id = ?',
    id,
  );
  const s = afterStudy(today, sub?.exam_date);
  await db.runAsync('UPDATE pages SET studied_on = ?, stage = ?, due = ? WHERE id = ?', today, s.stage, s.due, id);
}

export async function recordReview(db: SQLiteDatabase, page: Page, grade: Grade, today = todayStr()): Promise<void> {
  const sub = await db.getFirstAsync<{ exam_date: string }>('SELECT exam_date FROM subjects WHERE id = ?', page.subject_id);
  const reviewsToday = page.last_reviewed === today ? 2 : 1;
  const s = afterReview(page.stage, grade, today, page.important === 1, sub?.exam_date, reviewsToday);
  await db.runAsync(
    `UPDATE pages SET stage = ?, due = ?, last_reviewed = ?, reviews = reviews + 1,
       lapses = lapses + ?, studied_on = COALESCE(studied_on, ?) WHERE id = ?`,
    s.stage,
    s.due,
    today,
    grade === 'again' ? 1 : 0,
    today,
    page.id,
  );
}

export async function upcomingReviews(
  db: SQLiteDatabase,
  today = todayStr(),
  days = 7,
): Promise<{ due: string; n: number }[]> {
  return db.getAllAsync<{ due: string; n: number }>(
    `SELECT due, COUNT(*) AS n FROM pages WHERE due > ? GROUP BY due ORDER BY due LIMIT ?`,
    today,
    days,
  );
}

// ---------- study time ----------

export async function addStudySeconds(db: SQLiteDatabase, seconds: number, today = todayStr()): Promise<void> {
  if (seconds <= 0) return;
  await db.runAsync(
    'INSERT INTO study_log (day, seconds) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET seconds = seconds + excluded.seconds',
    today,
    Math.round(seconds),
  );
}

export async function studySecondsToday(db: SQLiteDatabase, today = todayStr()): Promise<number> {
  // study_remote holds the time studied on the person's other devices.
  const row = await db.getFirstAsync<{ seconds: number }>(
    `SELECT (SELECT COALESCE(SUM(seconds), 0) FROM study_log WHERE day = ?)
          + (SELECT COALESCE(SUM(seconds), 0) FROM study_remote WHERE day = ?) AS seconds`,
    today,
    today,
  );
  return row?.seconds ?? 0;
}

/** Time studied from `fromDay` (YYYY-MM-DD) up to today, in seconds, on this device and the person's other devices. */
export async function studySecondsSince(db: SQLiteDatabase, fromDay: string): Promise<number> {
  const row = await db.getFirstAsync<{ seconds: number }>(
    `SELECT (SELECT COALESCE(SUM(seconds), 0) FROM study_log WHERE day >= ?)
          + (SELECT COALESCE(SUM(seconds), 0) FROM study_remote WHERE day >= ?) AS seconds`,
    fromDay,
    fromDay,
  );
  return row?.seconds ?? 0;
}

/** Consecutive days (ending today or yesterday) with any study time. */
export async function streak(db: SQLiteDatabase, today = todayStr()): Promise<number> {
  const rows = await db.getAllAsync<{ day: string }>(
    `SELECT day FROM (SELECT day, seconds FROM study_log UNION ALL SELECT day, seconds FROM study_remote)
     WHERE seconds > 0 AND day <= ? GROUP BY day ORDER BY day DESC LIMIT 400`,
    today,
  );
  const days = new Set(rows.map((r) => r.day));
  let cursor = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(cursor)) {
    n++;
    cursor = addDays(cursor, -1);
  }
  return n;
}

/** For each of the last `n` days (oldest first, ending today): did the user study that day? */
export async function recentStudyDays(db: SQLiteDatabase, today = todayStr(), n = 7): Promise<boolean[]> {
  const from = addDays(today, -(n - 1));
  const rows = await db.getAllAsync<{ day: string }>(
    `SELECT day FROM (SELECT day, seconds FROM study_log UNION ALL SELECT day, seconds FROM study_remote)
     WHERE seconds > 0 AND day >= ? AND day <= ? GROUP BY day`,
    from,
    today,
  );
  const days = new Set(rows.map((r) => r.day));
  return Array.from({ length: n }, (_, i) => days.has(addDays(from, i)));
}

// ---------- points & stats ----------

export type XpReason = 'study' | 'review' | 'game' | 'game_perfect';

export async function addXp(db: SQLiteDatabase, amount: number, reason: XpReason, today = todayStr()): Promise<void> {
  if (amount <= 0) return;
  await db.runAsync('INSERT INTO xp_log (day, amount, reason) VALUES (?, ?, ?)', today, amount, reason);
}

export type Stats = {
  xp: number;
  xpToday: number;
  studied: number;
  reviews: number;
  mastered: number;
  games: number;
  perfectGames: number;
  streak: number;
};

export async function getStats(db: SQLiteDatabase, today = todayStr()): Promise<Stats> {
  const xp = await db.getFirstAsync<{ total: number | null; today: number | null; games: number; perfect: number }>(
    `SELECT SUM(amount) AS total,
       SUM(CASE WHEN day = ? THEN amount ELSE 0 END) AS today,
       SUM(CASE WHEN reason IN ('game', 'game_perfect') THEN 1 ELSE 0 END) AS games,
       SUM(CASE WHEN reason = 'game_perfect' THEN 1 ELSE 0 END) AS perfect
     FROM xp_log`,
    today,
  );
  const pages = await db.getFirstAsync<{ studied: number | null; reviews: number | null; mastered: number | null }>(
    `SELECT SUM(CASE WHEN studied_on IS NOT NULL THEN 1 ELSE 0 END) AS studied,
       SUM(reviews) AS reviews,
       SUM(CASE WHEN stage >= 3 THEN 1 ELSE 0 END) AS mastered
     FROM pages`,
  );
  return {
    xp: xp?.total ?? 0,
    xpToday: xp?.today ?? 0,
    games: xp?.games ?? 0,
    perfectGames: xp?.perfect ?? 0,
    studied: pages?.studied ?? 0,
    reviews: pages?.reviews ?? 0,
    mastered: pages?.mastered ?? 0,
    streak: await streak(db, today),
  };
}

/**
 * Cards that have words to play with (their passage or the user's notes).
 * Studied cards come first, but any card can be played: there is no minimum.
 */
export async function gamePool(db: SQLiteDatabase, subjectId?: number): Promise<PageWithSubject[]> {
  const where = subjectId ? 'AND p.subject_id = ?' : '';
  const params: number[] = subjectId ? [subjectId] : [];
  return db.getAllAsync<PageWithSubject>(
    `SELECT p.*, s.title AS subject_title, s.game AS subject_game, COALESCE((SELECT r.mode FROM recall_subjects r WHERE r.subject_id = s.id), 'meaning') AS subject_mode FROM pages p JOIN subjects s ON s.id = p.subject_id
     WHERE (TRIM(p.text) <> '' OR TRIM(p.keywords) <> '') AND ${STUDIED} ${where}
     ORDER BY (p.studied_on IS NULL), RANDOM() LIMIT 60`,
    ...params,
  );
}
