import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState, I18nManager } from 'react-native';

import { setArabicVoice } from '@/lib/cloud-voice';
import { newDeviceId } from '@/lib/cloud-ai';
import { DEFAULT_SETTINGS, getSettings, reminderState, saveSettings, type Settings } from '@/lib/db';
import { getStrings, type Strings } from '@/lib/i18n';
import { reminderDays } from '@/lib/reminder-days';
import { cancelReminders, scheduleDailyReminder } from '@/lib/reminders';
import { todayStr } from '@/lib/srs';
import { setSoundEnabled } from '@/lib/sound';

type AppContextValue = {
  ready: boolean;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  /** Re-reads the settings after a sync brought changes from another device. */
  reloadSettings: () => Promise<void>;
  s: Strings;
  rtl: boolean;
};

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext();
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    getSettings(db)
      .then(async (stored) => {
        if (!stored.deviceId) {
          stored = { ...stored, deviceId: newDeviceId() };
          await saveSettings(db, { deviceId: stored.deviceId }).catch(() => {});
        }
        setSettings(stored);
      })
      .finally(() => setReady(true));
  }, [db]);

  useEffect(() => {
    setSoundEnabled(settings.sound);
  }, [settings.sound]);

  useEffect(() => {
    setArabicVoice(settings.arVoice);
  }, [settings.arVoice]);

  // Keep the reminders in step with the settings (time, language, name) and with what is left to do:
  // only days with something to study or review get one, worked out again whenever the app is left.
  const { onboarded, reminderEnabled, reminderHour, reminderMinute, name, language, gender, profile } = settings;
  useEffect(() => {
    if (!ready || !onboarded) return;
    if (!reminderEnabled) {
      cancelReminders().catch(() => {});
      return;
    }
    const s = getStrings(language, gender, profile);
    const plan = async () => {
      const today = todayStr();
      const days = reminderDays({ today, ...(await reminderState(db, today)) });
      await scheduleDailyReminder({
        hour: reminderHour,
        minute: reminderMinute,
        title: s.reminderTitle(name.trim()),
        bodies: s.reminders,
        days,
      });
    };
    plan().catch(() => {});
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') plan().catch(() => {});
    });
    return () => sub.remove();
  }, [db, ready, onboarded, reminderEnabled, reminderHour, reminderMinute, name, language, gender, profile]);

  const updateSettings = useCallback(
    async (patch: Partial<Settings>) => {
      setSettings((prev) => ({ ...prev, ...patch }));
      await saveSettings(db, patch);
    },
    [db],
  );

  const reloadSettings = useCallback(async () => {
    setSettings(await getSettings(db));
  }, [db]);

  const value = useMemo<AppContextValue>(
    () => ({
      ready,
      settings,
      updateSettings,
      reloadSettings,
      s: getStrings(settings.language, settings.gender, settings.profile),
      rtl: settings.language === 'ar',
    }),
    [ready, settings, updateSettings, reloadSettings],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside <AppProvider>');
  return ctx;
}

/**
 * Layout helpers that follow the chosen language rather than the phone's locale.
 * The app language can differ from the system direction, so we flip relative to
 * whatever direction React Native is already using.
 */
// react-native-web has no `isRTL` field, only getConstants().
const SYSTEM_RTL = Boolean(I18nManager.isRTL ?? I18nManager.getConstants?.().isRTL);

export function useDirection() {
  const { rtl } = useApp();
  const flip = rtl !== SYSTEM_RTL;
  return {
    rtl,
    row: (flip ? 'row-reverse' : 'row') as 'row' | 'row-reverse',
    textAlign: (flip ? 'right' : 'left') as 'left' | 'right',
    writingDirection: (rtl ? 'rtl' : 'ltr') as 'rtl' | 'ltr',
    alignStart: (flip ? 'flex-end' : 'flex-start') as 'flex-start' | 'flex-end',
    /** Text alignment for content in a given direction, independent of the UI language. */
    alignFor: (dir: 'rtl' | 'ltr') => ((dir === 'rtl') !== SYSTEM_RTL ? 'right' : 'left') as 'left' | 'right',
  };
}
