/**
 * On the web a photo or PDF has no file to live in, so it is kept in the database. It used to be
 * written into each page row as a data: uri: a PDF saved as 100 pages was 100 full copies, and
 * every list of pages read all those images. Now the file is kept once in `media_blobs`, and pages
 * hold a short reference ("mediadb:<id>") that is turned back into the file only when it is shown
 * or uploaded. On the phone pages keep their file paths and nothing here applies.
 *
 * No path aliases here: the tests load this file straight into Node.
 */
import type { SyncDb } from './sync.ts';

export const MEDIA_PREFIX = 'mediadb:';

/** Creates the table and moves inline files out of page rows (one copy per distinct file). Safe on every start. */
const TABLE = 'CREATE TABLE IF NOT EXISTS media_blobs (id TEXT PRIMARY KEY, data TEXT NOT NULL)';

export async function migrateMedia(db: SyncDb): Promise<void> {
  await db.execAsync(TABLE);
  const inline = await db.getFirstAsync<{ n: number }>("SELECT COUNT(*) AS n FROM pages WHERE uri LIKE 'data:%'");
  if (!inline?.n) return;
  await db.withTransactionAsync(async () => {
    const files = await db.getAllAsync<{ uri: string }>("SELECT DISTINCT uri FROM pages WHERE uri LIKE 'data:%'");
    for (const f of files) {
      const ref = await storeInline(db, f.uri);
      // The uri is this device's own copy, not a synced edit: the sync triggers do not watch it.
      await db.runAsync('UPDATE pages SET uri = ? WHERE uri = ?', ref, f.uri);
    }
  });
}

/** Keeps a data: uri once and returns its reference; any other uri is returned as it is. */
export async function storeInline(db: SyncDb, uri: string): Promise<string> {
  if (!uri.startsWith('data:')) return uri;
  await db.execAsync(TABLE);
  const same = await db.getFirstAsync<{ id: string }>('SELECT id FROM media_blobs WHERE data = ? LIMIT 1', uri);
  if (same) return MEDIA_PREFIX + same.id;
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  await db.runAsync('INSERT INTO media_blobs (id, data) VALUES (?, ?)', id, uri);
  return MEDIA_PREFIX + id;
}

/** The file behind a reference (a data: uri), or the uri itself when it is not a reference. */
export async function resolveMedia(db: SyncDb, uri: string): Promise<string> {
  if (!uri.startsWith(MEDIA_PREFIX)) return uri;
  const row = await db.getFirstAsync<{ data: string }>('SELECT data FROM media_blobs WHERE id = ?', uri.slice(MEDIA_PREFIX.length));
  return row?.data ?? '';
}

/** Removes kept files that no page uses any more. */
export async function dropUnusedMedia(db: SyncDb): Promise<void> {
  await db.execAsync(TABLE);
  await db.runAsync(
    `DELETE FROM media_blobs WHERE ('${MEDIA_PREFIX}' || id) NOT IN (SELECT uri FROM pages WHERE uri LIKE '${MEDIA_PREFIX}%')`,
  );
}
