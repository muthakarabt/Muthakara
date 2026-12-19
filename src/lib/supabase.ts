import 'expo-sqlite/localStorage/install';

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

import { SUPABASE_KEY, SUPABASE_URL } from '@/lib/supabase-config';
import type { PulledRecord, Remote, SyncRecord } from '@/lib/sync';

export const accountsAvailable = !!(SUPABASE_URL && SUPABASE_KEY);

/**
 * Email codes need our own mail sender in Supabase (its built-in one only mails the
 * project's team), so the email option stays hidden until EXPO_PUBLIC_EMAIL_SIGN_IN=1.
 */
export const emailSignIn = process.env.EXPO_PUBLIC_EMAIL_SIGN_IN === '1';

export const supabase: SupabaseClient | null = accountsAvailable
  ? createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: {
        // On phones the session is kept in expo-sqlite's localStorage (installed above).
        storage: globalThis.localStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: Platform.OS === 'web',
        flowType: 'pkce',
      },
    })
  : null;

/** The signed-in person's sign-in token for the site's AI functions, or null when signed out. */
export async function accessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

/** Whether this account is subscribed and its free AI uses left, or null when signed out or offline. */
export async function aiAccess(): Promise<{ subscribed: boolean; left: number; total: number } | null> {
  if (!supabase) return null;
  const { data: session } = await supabase.auth.getSession();
  if (!session.session) return null;
  const { data, error } = await supabase.rpc('ai_access');
  if (!error && data && typeof data === 'object') {
    const a = data as { subscribed?: unknown; left?: unknown; total?: unknown };
    const left = typeof a.left === 'number' ? a.left : 0;
    // 10 for the first 100 accounts, 5 after (supabase/schema.sql: ai_free_total).
    return { subscribed: a.subscribed === true, left, total: typeof a.total === 'number' ? a.total : Math.max(5, left) };
  }
  // Before the subscriptions part of schema.sql is in the database.
  const old = await supabase.rpc('ai_uses_left');
  return old.error || typeof old.data !== 'number' ? null : { subscribed: false, left: old.data, total: Math.max(5, old.data) };
}

/**
 * Whether new accounts can still be created (closed testing, see signup_limit in schema.sql).
 * Null when it can't be known (offline, or the database part is not installed yet).
 */
export async function signupOpen(): Promise<boolean | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('signup_open');
  return error || typeof data !== 'boolean' ? null : data;
}

const BUCKET = 'media';
const PAGE = 1000;

function extensionFor(kind: string, uri: string): string {
  if (kind === 'pdf') return 'pdf';
  const m = /^data:image\/(\w+)/.exec(uri);
  return m ? m[1].replace('jpeg', 'jpg') : 'jpg';
}

async function blobToDataUri(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** The sync server for the signed-in person. */
export function supabaseRemote(client: SupabaseClient, userId: string): Remote {
  return {
    async push(records: SyncRecord[]) {
      const { error } = await client.rpc('sync_push', { records });
      if (error) throw error;
    },

    async pull(since: string | null) {
      const out: PulledRecord[] = [];
      for (let from = 0; ; from += PAGE) {
        let query = client
          .from('sync_records')
          .select('kind, uid, data, updated_at, deleted, server_ts')
          .order('server_ts', { ascending: true })
          .range(from, from + PAGE - 1);
        if (since) query = query.gt('server_ts', since);
        const { data, error } = await query;
        if (error) throw error;
        out.push(...((data ?? []) as PulledRecord[]).map((r) => ({ ...r, updated_at: Number(r.updated_at) })));
        if (!data || data.length < PAGE) break;
      }
      return out;
    },

    async uploadMedia(uid: string, uri: string, kind: string) {
      const ext = extensionFor(kind, uri);
      const path = `${userId}/${uid}.${ext}`;
      const contentType = kind === 'pdf' ? 'application/pdf' : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
      const body = Platform.OS === 'web' ? await (await fetch(uri)).blob() : await new File(uri).arrayBuffer();
      const { error } = await client.storage.from(BUCKET).upload(path, body, { contentType, upsert: true });
      if (error) throw error;
      return path;
    },

    async removeMedia(paths: string[]) {
      // Only this person's own folder; storage rules allow nothing else anyway.
      const own = paths.filter((p) => p.startsWith(`${userId}/`));
      for (let i = 0; i < own.length; i += 100) {
        const { error } = await client.storage.from(BUCKET).remove(own.slice(i, i + 100));
        if (error) throw error;
      }
    },

    async downloadMedia(path: string) {
      if (Platform.OS === 'web') {
        // The web app keeps photos inside its database, like when they are first added.
        const { data, error } = await client.storage.from(BUCKET).download(path);
        if (error || !data) throw error ?? new Error('download failed');
        return blobToDataUri(data);
      }
      const { data, error } = await client.storage.from(BUCKET).createSignedUrl(path, 600);
      if (error || !data) throw error ?? new Error('download failed');
      const dir = new Directory(Paths.document, 'media');
      dir.create({ idempotent: true, intermediates: true });
      const target = new File(dir, path.split('/').pop() ?? `${Date.now()}`);
      if (target.exists) target.delete();
      const file = await File.downloadFileAsync(data.signedUrl, target);
      return file.uri;
    },
  };
}

/** Removes every stored photo of the person (before their account is deleted). */
export async function deleteAllMedia(client: SupabaseClient, userId: string): Promise<void> {
  for (;;) {
    const { data, error } = await client.storage.from(BUCKET).list(userId, { limit: 100 });
    if (error) throw error;
    if (!data?.length) return;
    const { error: removeError } = await client.storage.from(BUCKET).remove(data.map((f) => `${userId}/${f.name}`));
    if (removeError) throw removeError;
  }
}
