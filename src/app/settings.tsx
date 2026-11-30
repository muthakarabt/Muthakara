import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Platform, Switch, View } from 'react-native';

import { Button, Card, IconBadge, Input, Row, Screen, Section, Segmented, Stepper, Txt, notify } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAccount } from '@/lib/account';
import { aiAvailable } from '@/lib/claude-helper';
import { useApp } from '@/lib/app-context';
import type { Profile } from '@/lib/db';
import { AI_KEY_URL } from '@/lib/ai';
import { CLAUDE_KEY_URL, CLAUDE_MODELS, isClaudeKey } from '@/lib/claude';
import { buildIcs, downloadIcs, googleCalendarUrl } from '@/lib/calendar';
import { pickForDay } from '@/lib/i18n';
import { todayStr } from '@/lib/srs';
import { scheduleDailyReminder } from '@/lib/reminders';
import { aiUsesLeft } from '@/lib/supabase';

export default function Settings() {
  const { settings, updateSettings, s } = useApp();
  const account = useAccount();
  const c = useTheme();
  const [name, setName] = useState(settings.name);
  const [aiKey, setAiKey] = useState(settings.aiKey);
  const [showOwnKey, setShowOwnKey] = useState(!!settings.aiKey);
  const usesLeft = useAiUsesLeft(account.signedIn);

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
                <Txt>{usesLeft === null ? '…' : s.aiFreeLeft(usesLeft)}</Txt>
                <Txt variant="caption" muted>
                  {s.aiFreeHint}
                </Txt>
                {usesLeft === 0 ? <Button variant="secondary" icon="star-outline" title={s.aiSubscribeSoon} onPress={() => {}} disabled /> : null}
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

      <Section title={s.aiSettingsTitle}>
        <Card>
          <Row align="flex-start">
            <IconBadge icon="sparkles-outline" size={36} tone="accent" />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt bold>{s.aiCloudLabel}</Txt>
              <Txt variant="caption" muted>
                {s.aiCloudBody}
              </Txt>
            </View>
            <Switch
              value={settings.aiCloud}
              onValueChange={(v) => updateSettings({ aiCloud: v })}
              trackColor={{ true: c.primary }}
            />
          </Row>
          {!showOwnKey ? (
            <Button variant="ghost" small icon="key-outline" title={s.aiOwnKeyTitle} onPress={() => setShowOwnKey(true)} />
          ) : null}
        </Card>
        {showOwnKey ? (
        <Card>
          <Txt bold>{s.aiOwnKeyTitle}</Txt>
          <Txt variant="caption" muted>
            {s.aiSettingsBody}
          </Txt>
          <Input
            label={s.aiKeyLabel}
            value={aiKey}
            onChangeText={setAiKey}
            autoCapitalize="none"
            autoCorrect={false}
            secureTextEntry
            dir="ltr"
            placeholder="sk-ant-… / AIza…"
          />
          {isClaudeKey(settings.aiKey) ? (
            <View style={{ gap: Spacing.two }}>
              <Txt variant="caption" muted>
                {s.aiModelLabel}
              </Txt>
              <Segmented
                value={settings.aiModel}
                options={CLAUDE_MODELS.map((m) => ({ value: m, label: s.aiModels[m] }))}
                onChange={(m) => updateSettings({ aiModel: m })}
              />
              <Txt variant="caption" muted>
                {s.aiModelHint}
              </Txt>
            </View>
          ) : null}
          <Row gap={Spacing.two}>
            <Button
              style={{ flex: 1 }}
              small
              icon="checkmark"
              title={s.save}
              disabled={aiKey.trim() === settings.aiKey}
              onPress={async () => {
                await updateSettings({ aiKey: aiKey.trim() });
                notify(s.aiKeySaved);
              }}
            />
          </Row>
          <Row gap={Spacing.two}>
            <Button
              style={{ flex: 1 }}
              small
              variant="secondary"
              icon="open-outline"
              title={s.aiGetClaudeKey}
              onPress={() => Linking.openURL(CLAUDE_KEY_URL)}
            />
            <Button
              style={{ flex: 1 }}
              small
              variant="secondary"
              icon="open-outline"
              title={s.aiGetKey}
              onPress={() => Linking.openURL(AI_KEY_URL)}
            />
          </Row>
        </Card>
        ) : null}
      </Section>

      <Section title={s.howItWorks}>
        <Card tone="primary">
          <Row align="flex-start">
            <IconBadge icon="leaf-outline" size={36} />
            <Txt style={{ flex: 1 }}>{s.howItWorksBody}</Txt>
          </Row>
        </Card>
      </Section>
    </Screen>
  );
}

/** Free AI uses left on the signed-in account; refreshed whenever the screen opens. */
function useAiUsesLeft(signedIn: boolean): number | null {
  const [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    aiUsesLeft().then((n) => alive && setLeft(n));
    return () => {
      alive = false;
    };
  }, [signedIn]);
  return signedIn ? left : null;
}
