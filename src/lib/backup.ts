/**
 * A backup file of everything the student wrote and their progress, to keep outside the app:
 * subjects, parts with their texts, notes and review dates, writing settings, points and study days.
 * Photos and PDF files are not in it (they would make it huge): their parts come back as text only.
 *
 * Restoring adds the subjects of the file next to what is already in the app; nothing is deleted.
 * No path aliases here: the tests load this file straight into Node.
 */
import type { SyncDb } from './sync.ts';

export const BACKUP_APP = 'muthakara';
export const BACKUP_VERSION = 1;

type Row = Record<string, unknown>;

export type Backup = {
  app: typeof BACKUP_APP;
  version: number;
  exported_at: string;
  subjects: Row[];
  pages: Row[];
  recall_subjects: Row[];
  xp_log: Row[];
  study_log: Row[];
};

const SUBJECT_COLUMNS = ['id', 'title', 'game', 'exam_date', 'created_at'];
const PAGE_COLUMNS = [
  'subject_id', 'kind', 'label', 'position', 'text', 'keywords', 'question', 'qa', 'important', 'explain',
  'stage', 'due', 'studied_on', 'last_reviewed', 'reviews', 'lapses', 'created_at',
];

async function columns(db: SyncDb, table: string): Promise<Set<string>> {
  const rows = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`);
  return new Set(rows.map((r) => r.name));
}

/** Columns of `wanted` that this device's table has (older databases may lack a few). */
async function present(db: SyncDb, table: string, wanted: string[]): Promise<string[]> {
  const have = await columns(db, table);
  return wanted.filter((c) => have.has(c));
}

export async function makeBackup(db: SyncDb, now = new Date()): Promise<Backup> {
  const sc = await present(db, 'subjects', SUBJECT_COLUMNS);
  const pc = await present(db, 'pages', PAGE_COLUMNS);
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exported_at: now.toISOString(),
    subjects: await db.getAllAsync<Row>(`SELECT ${sc.join(', ')} FROM subjects ORDER BY id`),
    pages: await db.getAllAsync<Row>(`SELECT ${pc.join(', ')} FROM pages ORDER BY subject_id, position`),
    recall_subjects: await db.getAllAsync<Row>('SELECT subject_id, mode, pass FROM recall_subjects'),
    xp_log: await db.getAllAsync<Row>('SELECT day, amount, reason FROM xp_log ORDER BY id'),
    study_log: await db.getAllAsync<Row>('SELECT day, seconds FROM study_log ORDER BY day'),
  };
}

export class BackupError extends Error {}

/** Reads a backup file's text, or throws BackupError when it is not one. */
export function parseBackup(text: string): Backup {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupError('not_json');
  }
  const b = data as Partial<Backup>;
  if (!b || b.app !== BACKUP_APP || !Array.isArray(b.subjects) || !Array.isArray(b.pages)) throw new BackupError('not_backup');
  if (Number(b.version) > BACKUP_VERSION) throw new BackupError('newer');
  return {
    app: BACKUP_APP,
    version: Number(b.version) || 1,
    exported_at: String(b.exported_at ?? ''),
    subjects: b.subjects,
    pages: b.pages,
    recall_subjects: Array.isArray(b.recall_subjects) ? b.recall_subjects : [],
    xp_log: Array.isArray(b.xp_log) ? b.xp_log : [],
    study_log: Array.isArray(b.study_log) ? b.study_log : [],
  };
}

const str = (v: unknown, fallback = '') => (v === null || v === undefined ? fallback : String(v));
const strOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : String(v));
const int = (v: unknown) => Math.trunc(Number(v) || 0);

/** Adds a backup's subjects (with their parts and progress) to the app. Returns how many subjects and parts. */
export async function restoreBackup(db: SyncDb, b: Backup): Promise<{ subjects: number; pages: number }> {
  const pc = new Set(await present(db, 'pages', PAGE_COLUMNS));
  const now = new Date().toISOString();
  let subjects = 0;
  let pages = 0;
  await db.withTransactionAsync(async () => {
    const ids = new Map<number, number>();
    for (const s of b.subjects) {
      const res = await db.runAsync(
        'INSERT INTO subjects (title, game, exam_date, created_at) VALUES (?, ?, ?, ?)',
        str(s.title, '—'),
        str(s.game, 'mix'),
        str(s.exam_date),
        str(s.created_at, now),
      );
      ids.set(int(s.id), Number(res.lastInsertRowId));
      subjects++;
    }
    for (const p of b.pages) {
      const subjectId = ids.get(int(p.subject_id));
      if (!subjectId) continue;
      const text = str(p.text);
      // Photos and PDFs are not in the file: such a part comes back as text, or not at all when it has none.
      if (!text.trim() && !str(p.question).trim() && !str(p.keywords).trim()) continue;
      const kind = str(p.kind) === 'read' ? 'read' : 'text';
      const row: Record<string, string | number | null> = {
        subject_id: subjectId,
        kind,
        uri: '',
        label: str(p.label),
        position: int(p.position),
        text,
        keywords: str(p.keywords),
        question: str(p.question),
        qa: int(p.qa),
        important: int(p.important),
        explain: str(p.explain),
        stage: int(p.stage),
        due: strOrNull(p.due),
        studied_on: strOrNull(p.studied_on),
        last_reviewed: strOrNull(p.last_reviewed),
        reviews: int(p.reviews),
        lapses: int(p.lapses),
        created_at: str(p.created_at, now),
      };
      const cols = Object.keys(row).filter((c) => c === 'uri' || pc.has(c));
      await db.runAsync(
        `INSERT INTO pages (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
        ...cols.map((c) => row[c]),
      );
      pages++;
    }
    for (const r of b.recall_subjects) {
      const subjectId = ids.get(int(r.subject_id));
      if (!subjectId) continue;
      await db.runAsync(
        'INSERT OR REPLACE INTO recall_subjects (subject_id, mode, pass) VALUES (?, ?, ?)',
        subjectId,
        str(r.mode, 'verbatim'),
        r.pass === null || r.pass === undefined ? null : int(r.pass),
      );
    }
    // Study days: keep the longer time of the two for a day, so streaks survive.
    for (const d of b.study_log) {
      await db.runAsync(
        'INSERT INTO study_log (day, seconds) VALUES (?, ?) ON CONFLICT(day) DO UPDATE SET seconds = MAX(seconds, excluded.seconds)',
        str(d.day),
        int(d.seconds),
      );
    }
    // Points: only when this app has none yet, so restoring twice does not double them.
    const xp = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM xp_log');
    if (!xp?.n) {
      for (const x of b.xp_log) {
        await db.runAsync('INSERT INTO xp_log (day, amount, reason) VALUES (?, ?, ?)', str(x.day), int(x.amount), str(x.reason));
      }
    }
  });
  return { subjects, pages };
}

/** File name with the date, e.g. muthakara-backup-2026-12-03.json. */
export function backupFileName(now = new Date()): string {
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  return `muthakara-backup-${d}.json`;
}
