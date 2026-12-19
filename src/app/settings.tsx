import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Linking, Platform, Switch, View } from 'react-native';

import { BackupCard } from '@/components/backup-card';
import { ListenSpeed } from '@/components/listen-speed';
import { Button, Card, IconBadge, Input, Row, Screen, Section, Segmented, Stepper, Txt, notify } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAccount } from '@/lib/account';
import { aiAvailable } from '@/lib/claude-helper';
import { firstLessonEnabled } from '@/lib/first-lesson';
import { useApp } from '@/lib/app-context';
import type { Profile } from '@/lib/db';
import { buildIcs, downloadIcs, googleCalendarUrl } from '@/lib/calendar';
import { pickForDay } from '@/lib/i18n';
import { todayStr } from '@/lib/srs';
import { scheduleDailyReminder } from '@/lib/reminders';
import { openCheckout } from '@/lib/subscribe';
import { aiAccess } from '@/lib/supabase';
import { changeOwnerLimit, loadOwnerLimit, ownerLimitEnabled, type LimitChoice } from '@/lib/daily-limit-client';

export default function Settings() {
  const { settings, updateSettings, s } = useApp();
  const account = useAccount();
  const c = useTheme();
  const [name, setName] = useState(settings.name);
  const ai = useAiAccess(account.signedIn);

  const toggleReminder = async (enabled: boolean) => {
    if (enabled && Platform.OS !== 'web') {
      // Ask for permission right away so we can tell the user if it is blocked.
      const ok = await scheduleDailyReminder({
        hour: settings.reminderHour,
        minute: settings.reminderMinute,
        title: s.reminderTitle(settings.name),
        bodies: s.reminders,
      });
      if (!ok) {
        notify(s.notifDenied);
        return;
      }
    }
    await updateSettings({ reminderEnabled: enabled });
  };

  const row = (label: string, control: React.ReactNode) => (
    <Row style={{ justifyContent: 'space-between' }}>
      <Txt style={{ flex: 1 }}>{label}</Txt>
      {control}
    </Row>
  );

  return (
    <Screen title={s.settings}>
      {account.available ? (
        <Section title={s.accountTitle}>
          <Card onPress={() => router.push('/account')}>
            <Row>
              <IconBadge icon={account.signedIn ? 'cloud-done-outline' : 'cloud-upload-outline'} tone="primary" />
              <Txt style={{ flex: 1 }}>{account.signedIn ? s.signedInAs(account.email ?? '') : s.accountPitch}</Txt>
            </Row>
          </Card>
        </Section>
      ) : null}
      {firstLessonEnabled() ? (
        <Card onPress={() => router.push('/guide')}>
          <Row>
            <IconBadge icon="help-circle-outline" tone="primary" />
            <Txt style={{ flex: 1 }}>{s.guideOpen}</Txt>
          </Row>
        </Card>
      ) : null}

      <Section title={s.yourName}>
        <Input value={name} onChangeText={setName} onBlur={() => updateSettings({ name: name.trim() })} />
      </Section>

      <Section title={s.chooseLanguage}>
        <Segmented
          options={[
            { value: 'ar', label: 'العربية' },
            { value: 'en', label: 'English' },
          ]}
          value={settings.language}
          onChange={(language) => updateSettings({ language })}
        />
        {settings.language === 'ar' ? (
          <Segmented
            options={[
              { value: 'm', label: s.male },
              { value: 'f', label: s.female },
            ]}
            value={settings.gender}
            onChange={(gender) => updateSettings({ gender })}
          />
        ) : null}
      </Section>

      <Section title={s.whoAreYou}>
        <Segmented<Profile>
          options={(['university', 'school', 'self'] as Profile[]).map((p) => ({ value: p, label: s.profiles[p] }))}
          value={settings.profile}
          onChange={(profile) => updateSettings({ profile })}
        />
      </Section>

      <Section title={s.timerTitle}>
        <Card>
          {row(
            s.timerEnabled,
            <Switch value={settings.breaksEnabled} onValueChange={(v) => updateSettings({ breaksEnabled: v })} />,
          )}
          {settings.breaksEnabled ? (
            <>
              {row(
                s.focusLength,
                <Stepper
                  value={settings.focusMinutes}
                  min={10}
                  max={90}
                  step={5}
                  format={(v) => s.minutesShort(v)}
                  onChange={(v) => updateSettings({ focusMinutes: v })}
                />,
              )}
              {row(
                s.breakLength,
                <Stepper
                  value={settings.breakMinutes}
                  min={3}
                  max={30}
                  format={(v) => s.minutesShort(v)}
                  onChange={(v) => updateSettings({ breakMinutes: v })}
                />,
              )}
            </>
          ) : null}
        </Card>
      </Section>

      <Section title={s.studySession}>
        <Card>
          {row(
            s.dailyMinutes,
            <Stepper
              value={settings.dailyMinutes}
              min={5}
              max={120}
              step={5}
              format={(v) => s.minutesShort(v)}
              onChange={(v) => updateSettings({ dailyMinutes: v })}
            />,
          )}
          <View style={{ gap: Spacing.two }}>
            <Txt>{s.answerTime}</Txt>
            <Segmented
              options={[30, 60, 90].map((v) => ({ value: v, label: s.seconds(v) }))}
              value={settings.answerSeconds}
              onChange={(v) => updateSettings({ answerSeconds: v })}
            />
          </View>
          <View style={{ gap: Spacing.two }}>
            <Txt>{s.listenRepeats}</Txt>
            <Segmented
              options={[1, 2].map((v) => ({ value: v, label: s.times(v) }))}
              value={settings.listenRepeats}
              onChange={(v) => updateSettings({ listenRepeats: v })}
            />
          </View>
          <View style={{ gap: Spacing.two }}>
            <Txt>{s.listenSpeed}</Txt>
            <ListenSpeed />
          </View>
        </Card>
      </Section>

      <Section title={s.reminder}>
        <Card>
          {Platform.OS !== 'web'
            ? row(
                s.reminder,
                <Switch value={settings.reminderEnabled} onValueChange={toggleReminder} trackColor={{ true: c.primary }} />,
              )
            : null}
          {Platform.OS === 'web' || settings.reminderEnabled ? (
            <View style={{ gap: Spacing.two }}>
              <Txt>{s.reminderTime}</Txt>
              {/* Clock time always reads hour:minute, left to right. */}
              <View
                style={{ flexDirection: 'row', direction: 'ltr', alignItems: 'center', gap: Spacing.two, justifyContent: 'center' }}>
                <Stepper
                  value={settings.reminderHour}
                  min={0}
                  max={23}
                  format={(v) => String(v).padStart(2, '0')}
                  onChange={(v) => updateSettings({ reminderHour: v })}
                />
                <Txt variant="title">:</Txt>
                <Stepper
                  value={settings.reminderMinute}
                  min={0}
                  max={55}
                  step={5}
                  format={(v) => String(v).padStart(2, '0')}
                  onChange={(v) => updateSettings({ reminderMinute: v })}
                />
              </View>
            </View>
          ) : null}
          {Platform.OS === 'web' ? (
            <View style={{ gap: Spacing.two }}>
              <Txt variant="caption" muted>
                {s.reminderWebNote}
              </Txt>
              <Button
                variant="secondary"
                icon="logo-google"
                title={s.addToGoogleCalendar}
                onPress={() =>
                  Linking.openURL(
                    googleCalendarUrl({
                      hour: settings.reminderHour,
                      minute: settings.reminderMinute,
                      // no name in the link: it goes to Google
                      title: s.reminderTitle(''),
                      body: pickForDay(s.reminders, todayStr()),
                    }),
                  )
                }
              />
              <Button
                variant="ghost"
                icon="calendar-outline"
                title={s.downloadCalendar}
                onPress={() =>
                  downloadIcs(
                    buildIcs({
                      hour: settings.reminderHour,
                      minute: settings.reminderMinute,
                      title: s.reminderTitle(settings.name.trim()),
                      bodies: s.reminders,
                    }),
                  )
                }
              />
            </View>
          ) : null}
        </Card>
      </Section>

      {aiAvailable() ? (
        <Section title={s.helperSettingsTitle}>
          <Card style={{ gap: Spacing.two }}>
            {account.signedIn ? (
              <>
                {ai?.subscribed ? (
                  <Txt>{s.aiSubscribed}</Txt>
                ) : (
                  <>
                    {/* No count of the free uses (owner's call, 12 Dec): only a clear line once they are finished. */}
                    {ai?.left === 0 ? <Txt bold>{s.aiFreeUsed}</Txt> : null}
                    <Txt variant="caption" muted>
                      {s.aiFreeHint}
                    </Txt>
                    <Button
                      variant={ai?.left === 0 ? 'primary' : 'secondary'}
                      icon="star-outline"
                      title={s.aiSubscribe}
                      onPress={() => void openCheckout()}
                    />
                    <Txt variant="caption" muted>
                      {s.aiSubscribeHint}
                    </Txt>
                  </>
                )}
              </>
            ) : (
              <>
                <Txt>{s.aiNeedsAccount}</Txt>
                <Button variant="secondary" icon="person-circle-outline" title={s.aiSignIn} onPress={() => router.push('/account')} />
              </>
            )}
          </Card>
        </Section>
      ) : null}

      <Card>
        {row(
          s.sound,
          <Switch value={settings.sound} onValueChange={(v) => updateSettings({ sound: v })} trackColor={{ true: c.primary }} />,
        )}
      </Card>

      {/* The AI reading switch is gone from the student's settings (owner's call, 12 Dec); AI stays on inside. */}

      {/* Backup stays: a file copy of the materials for a deleted account or a new device. */}
      <Section title={s.backupTitle}>
        <BackupCard />
      </Section>

      <Section title={s.howItWorks}>
        <Card tone="primary">
          <Row align="flex-start">
            <IconBadge icon="leaf-outline" size={36} />
            <Txt style={{ flex: 1 }}>{s.howItWorksBody}</Txt>
          </Row>
        </Card>
      </Section>

      {ownerLimitEnabled && account.signedIn ? <OwnerLimit /> : null}
    </Screen>
  );
}

/** Owner-only row: the server shows it only to the owner's accounts and asks for the password on every change. */
function OwnerLimit() {
  const { s } = useApp();
  const [limit, setLimit] = useState<LimitChoice | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadOwnerLimit().then((r) => alive && setLimit(r.admin ? r.limit : null));
      return () => {
        alive = false;
      };
    }, []),
  );
  if (limit === null) return null;
  const change = async (to: LimitChoice) => {
    setBusy(true);
    const r = await changeOwnerLimit(to, password);
    setBusy(false);
    // The password is never kept: cleared after every try.
    setPassword('');
    if (r === 'ok') {
      setLimit(to);
      notify(s.ownerLimitDone);
    } else {
      notify(
        r === 'wrong_password'
          ? s.ownerLimitWrong
          : r === 'locked'
            ? s.ownerLimitLocked
            : r === 'not_set'
              ? s.ownerLimitNotSet
              : s.ownerLimitFailed,
      );
    }
  };
  return (
    <Section title={s.ownerLimitTitle}>
      <Card style={{ gap: Spacing.two }}>
        <Txt bold>{s.ownerLimitNow(limit)}</Txt>
        <Txt variant="caption" muted>
          {s.ownerLimitHint}
        </Txt>
        <Input
          label={s.ownerLimitPassword}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          dir="ltr"
        />
        {([20, 50] as const).map((n) => (
          <Button
            key={n}
            variant={n === limit ? 'secondary' : 'primary'}
            title={s.ownerLimitSet(n)}
            loading={busy}
            disabled={n === limit || password.length < 1}
            onPress={() => void change(n)}
          />
        ))}
      </Card>
    </Section>
  );
}

/** Subscription and free AI uses of the signed-in account; refreshed whenever the screen opens. */
function useAiAccess(signedIn: boolean): { subscribed: boolean; left: number; total: number } | null {
  const [access, setAccess] = useState<{ subscribed: boolean; left: number; total: number } | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      let alive = true;
      aiAccess().then((a) => alive && setAccess(a));
      return () => {
        alive = false;
      };
    }, [signedIn]),
  );
  return signedIn ? access : null;
}
