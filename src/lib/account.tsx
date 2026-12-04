import type { Session } from '@supabase/supabase-js';
import * as Linking from 'expo-linking';
import { useSQLiteContext } from 'expo-sqlite';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useApp } from '@/lib/app-context';
import { deleteFiles } from '@/lib/media';
import { accountsAvailable, deleteAllMedia, supabase, supabaseRemote } from '@/lib/supabase';
import { runSync, wipeLocalData } from '@/lib/sync';

export type SyncStatus = 'idle' | 'syncing' | 'done' | 'error';

type AccountValue = {
  /** False until the Supabase project is set up; the app then has no account features. */
  available: boolean;
  /** Still reading a saved sign-in from the device. */
  loading: boolean;
  email: string | null;
  signedIn: boolean;
  status: SyncStatus;
  lastSync: number | null;
  /** Bumps after each sync that brought changes, so open screens can reload. */
  syncCount: number;
  /** captchaToken: the pending "are you a person?" check (src/lib/captcha.ts), when it is on. */
  sendCode: (email: string, captchaToken?: Promise<string>) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  syncNow: () => Promise<boolean>;
  /**
   * Sends the last changes up, then signs out and clears this device. Returns false, and does
   * nothing, when the changes could not be sent (usually no internet), unless `force` is set.
   */
  signOut: (force?: boolean) => Promise<boolean>;
  deleteAccount: () => Promise<void>;
};

const AccountContext = createContext<AccountValue | null>(null);

/** Sync this often while the app is open. */
const SYNC_EVERY_MS = 3 * 60 * 1000;

export function AccountProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const { ready, settings, reloadSettings } = useApp();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(accountsAvailable);
  const [status, setStatus] = useState<SyncStatus>('idle');
  const [lastSync, setLastSync] = useState<number | null>(null);
  const [syncCount, setSyncCount] = useState(0);
  const running = useRef<Promise<boolean> | null>(null);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth
      .getSession()
      .then(({ data }) => setSession(data.session))
      .finally(() => setLoading(false));
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user.id ?? null;
  const device = settings.deviceId;

  const syncNow = useCallback(async (): Promise<boolean> => {
    if (!supabase || !userId || !device) return false;
    if (running.current) return running.current;
    const client = supabase;
    const job = (async () => {
      setStatus('syncing');
      try {
        const report = await runSync(db, supabaseRemote(client, userId), userId, device);
        deleteFiles(report.removedUris);
        if (report.settingsChanged) await reloadSettings();
        if (report.pulled) setSyncCount((n) => n + 1);
        setLastSync(Date.now());
        setStatus(report.mediaErrors ? 'error' : 'done');
        return true;
      } catch {
        // Usually no internet. Everything stays on the device and goes up next time.
        setStatus('error');
        return false;
      } finally {
        running.current = null;
      }
    })();
    running.current = job;
    return job;
  }, [db, userId, device, reloadSettings]);

  // Sync when signed in, every few minutes, when the app comes back, and when the internet returns.
  useEffect(() => {
    if (!ready || !userId) return;
    syncNow();
    const timer = setInterval(syncNow, SYNC_EVERY_MS);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncNow();
    });
    const online = () => syncNow();
    if (Platform.OS === 'web') window.addEventListener('online', online);
    return () => {
      clearInterval(timer);
      appState.remove();
      if (Platform.OS === 'web') window.removeEventListener('online', online);
    };
  }, [ready, userId, syncNow]);

  const sendCode = useCallback(async (email: string, captchaToken?: Promise<string>) => {
    if (!supabase) return;
    const token = captchaToken ? await captchaToken : undefined;
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: true, captchaToken: token },
    });
    if (error) throw error;
  }, []);

  const verifyCode = useCallback(async (email: string, code: string) => {
    if (!supabase) return;
    const { error } = await supabase.auth.verifyOtp({ email: email.trim(), token: code.trim(), type: 'email' });
    if (error) throw error;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    if (!supabase) return;
    if (Platform.OS === 'web') {
      // The page leaves for Google and comes back to /account, where the sign-in completes.
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: `${window.location.origin}/account` },
      });
      if (error) throw error;
      return;
    }
    const redirectTo = Linking.createURL('account');
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo, skipBrowserRedirect: true },
    });
    if (error || !data.url) throw error ?? new Error('no url');
    const result = await WebBrowser.openAuthSessionAsync(data.url, redirectTo);
    if (result.type !== 'success') return;
    const code = Linking.parse(result.url).queryParams?.code;
    if (typeof code !== 'string') throw new Error('no code');
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) throw exchangeError;
  }, []);

  const signOut = useCallback(async (force = false): Promise<boolean> => {
    if (!supabase) return false;
    // Clearing the device after a failed sync would lose what never reached the account.
    const synced = await syncNow();
    if (!synced && !force) return false;
    await supabase.auth.signOut().catch(() => {});
    // The lessons stay in the account; the device is cleared so the next person starts fresh.
    await wipeLocalData(db);
    await reloadSettings();
    setLastSync(null);
    setStatus('idle');
    return true;
  }, [db, syncNow, reloadSettings]);

  const deleteAccount = useCallback(async () => {
    if (!supabase || !userId) return;
    await deleteAllMedia(supabase, userId);
    const { error } = await supabase.rpc('delete_my_account');
    if (error) throw error;
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    await wipeLocalData(db);
    await reloadSettings();
    setLastSync(null);
    setStatus('idle');
  }, [db, userId, reloadSettings]);

  const value = useMemo<AccountValue>(
    () => ({
      available: accountsAvailable,
      loading,
      email: session?.user.email ?? null,
      signedIn: !!session,
      status,
      lastSync,
      syncCount,
      sendCode,
      verifyCode,
      signInWithGoogle,
      syncNow,
      signOut,
      deleteAccount,
    }),
    [loading, session, status, lastSync, syncCount, sendCode, verifyCode, signInWithGoogle, syncNow, signOut, deleteAccount],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

export function useAccount(): AccountValue {
  const ctx = useContext(AccountContext);
  if (!ctx) throw new Error('useAccount must be used inside <AccountProvider>');
  return ctx;
}
