import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import Ionicons from '@expo/vector-icons/Ionicons';
import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { type ErrorBoundaryProps } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View, useColorScheme } from 'react-native';

import { RewardsProvider } from '@/components/rewards';
import { UpdateBanner } from '@/components/update-banner';
import { Backdrop } from '@/components/ui';
import { Colors } from '@/constants/theme';
import { AccountProvider } from '@/lib/account';
import { markActive } from '@/lib/activity';
import { AppProvider, useApp } from '@/lib/app-context';
import { DATABASE_NAME, migrate } from '@/lib/db';
import { tabMoving, useSingleTab } from '@/lib/single-tab';
import { isUpdateError } from '@/lib/app-update';
import { UPDATE_READY } from '@/lib/i18n';

/** Shown when the app cannot start, instead of a blank page, so the person knows what to do. */
function StartupHelp({ detail, onRetry }: { detail?: string; onRetry: () => void }) {
  const scheme = useColorScheme();
  const c = Colors[scheme === 'dark' ? 'dark' : 'light'];
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: c.background }}>
      <Text style={{ fontSize: 18, fontWeight: '700', color: c.text, textAlign: 'center' }}>ما قدر التطبيق يفتح</Text>
      <Text style={{ fontSize: 15, color: c.text, textAlign: 'center', lineHeight: 24 }}>
        {'سكّر أي تبويب ثاني مفتوح فيه مذاكرة، وبعدين اضغط "حدّث".\nإذا ما زبط، جرّب متصفح Chrome بدون التصفح الخفي.'}
      </Text>
      <Text style={{ fontSize: 13, color: c.text, opacity: 0.6, textAlign: 'center' }}>
        {"Close any other tab with Muthakara open, then tap Reload."}
      </Text>
      <Pressable
        onPress={onRetry}
        style={{ backgroundColor: c.primary, paddingVertical: 12, paddingHorizontal: 32, borderRadius: 14 }}>
        <Text style={{ color: c.primaryText, fontSize: 16, fontWeight: '700' }}>حدّث · Reload</Text>
      </Pressable>
      {detail ? <Text style={{ fontSize: 11, color: c.text, opacity: 0.5, textAlign: 'center' }}>{detail}</Text> : null}
    </View>
  );
}

/** A newer version went live while the app was open: say so kindly and offer a reload, not an error. */
function UpdateReady({ onUpdate }: { onUpdate: () => void }) {
  const scheme = useColorScheme();
  const c = Colors[scheme === 'dark' ? 'dark' : 'light'];
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14, backgroundColor: c.background }}>
      <Ionicons name="sparkles" size={44} color={c.primary} />
      <Text style={{ fontSize: 20, fontWeight: '700', color: c.text, textAlign: 'center' }}>{UPDATE_READY.ar.title}</Text>
      <Text style={{ fontSize: 15, color: c.text, textAlign: 'center', lineHeight: 24, maxWidth: 360 }}>
        {UPDATE_READY.ar.body}
      </Text>
      <Text style={{ fontSize: 13, color: c.text, opacity: 0.6, textAlign: 'center', maxWidth: 360 }}>
        {UPDATE_READY.en.body}
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={onUpdate}
        style={{ backgroundColor: c.primary, paddingVertical: 12, paddingHorizontal: 36, borderRadius: 14 }}>
        <Text style={{ color: c.primaryText, fontSize: 16, fontWeight: '700' }}>
          {`${UPDATE_READY.ar.button} · ${UPDATE_READY.en.button}`}
        </Text>
      </Pressable>
    </View>
  );
}

function reloadPage() {
  if (Platform.OS === 'web') window.location.reload();
}

/** Any error while starting (for example the browser refusing the database) shows help instead of a blank page. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  if (Platform.OS === 'web' && isUpdateError(error)) return <UpdateReady onUpdate={reloadPage} />;
  return (
    <StartupHelp
      detail={error?.message?.slice(0, 200)}
      onRetry={() => {
        if (Platform.OS === 'web') reloadPage();
        else retry();
      }}
    />
  );
}

/** True once `ms` have passed: the loading spinner then offers help instead of spinning forever. */
function useSlow(ms: number): boolean {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), ms);
    return () => clearTimeout(t);
  }, [ms]);
  return slow;
}

function AppStack({ fontsReady }: { fontsReady: boolean }) {
  const { ready } = useApp();
  const scheme = useColorScheme();
  const c = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const slow = useSlow(15000);
  if ((!ready || !fontsReady) && slow) return <StartupHelp onRetry={reloadPage} />;
  if (!ready || !fontsReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Backdrop />
        <ActivityIndicator color={c.primary} />
      </View>
    );
  }
  return (
    <>
      <Stack
        screenOptions={{
          // Each screen draws its own header on top of the coloured backdrop.
          headerShown: false,
          contentStyle: { backgroundColor: c.background },
          animation: 'slide_from_right',
        }}>
        <Stack.Screen name="welcome" options={{ gestureEnabled: false }} />
      </Stack>
      {/* A newer version is live: a notice only, never a forced reload. */}
      <UpdateBanner />
    </>
  );
}

export default function RootLayout() {
  const scheme = useColorScheme();
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  const c = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const [loaded, error] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
    ...Ionicons.font,
  });
  const tabReady = useSingleTab();
  // On the web, keys (typing an answer, Enter) count as activity too.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.addEventListener('keydown', markActive);
    return () => document.removeEventListener('keydown', markActive);
  }, []);
  const slow = useSlow(15000);
  const waited = useSlow(600);
  if (!tabReady && slow) return <StartupHelp onRetry={reloadPage} />;
  if (!tabReady) {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24, backgroundColor: c.background }}>
        <ActivityIndicator color={c.primary} />
        {waited && tabMoving() ? (
          // The browser lets only one tab open the study database at a time.
          <Text style={{ color: c.textSecondary, textAlign: 'center', lineHeight: 22, maxWidth: 340 }}>
            {'مذاكرة مفتوح في تبويب ثاني. المتصفح ما يسمح يفتح نفس البيانات في تبويبين، فنقفله هناك ونفتحه هنا. شغلك محفوظ.\nThe app is open in another tab. It can only run in one tab, so it is moving here. Nothing is lost.'}
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <ThemeProvider
      value={{ ...base, colors: { ...base.colors, primary: c.primary, background: c.background, card: c.cardSolid } }}>
      <StatusBar style="auto" />
      <SQLiteProvider databaseName={DATABASE_NAME} onInit={migrate}>
        <AppProvider>
          <AccountProvider>
            <RewardsProvider>
              {/* Any touch or scroll anywhere tells the study clock the student is still here. */}
              <View
                style={{ flex: 1 }}
                onStartShouldSetResponderCapture={() => (markActive(), false)}
                onMoveShouldSetResponderCapture={() => (markActive(), false)}>
                {/* If the font fails to load we still open the app with the system font. */}
                <AppStack fontsReady={loaded || !!error} />
              </View>
            </RewardsProvider>
          </AccountProvider>
        </AppProvider>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
