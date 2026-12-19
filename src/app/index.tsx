import { Image } from 'expo-image';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Text, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import {
  Button,
  Card,
  Empty,
  GradientCard,
  Icon,
  IconBadge,
  IconButton,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Section,
  Txt,
  type IconName,
} from '@/components/ui';
import { Font, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp, useDirection } from '@/lib/app-context';
import {
  countNewPages,
  reviewedTodayCount,
  studiedTodayCount,
  duePages,
  getStats,
  listSubjects,
  recentStudyDays,
  studySecondsToday,
  studySecondsSince,
  upcomingExams,
  upcomingReviews,
  type Stats,
  type Subject,
  type SubjectSummary,
} from '@/lib/db';
import { useAccount } from '@/lib/account';
import { aiAvailable } from '@/lib/claude-helper';
import { firstLessonEnabled, isBrandNew } from '@/lib/first-lesson';
import { ACHIEVEMENTS } from '@/lib/game';
import { aiAccess } from '@/lib/supabase';
import { formatDate, pickForDay, withName } from '@/lib/i18n';
import { daysToExam, newPartsPerDay, reviewsPerDay, todayStr } from '@/lib/srs';

const LOGO = require('../../assets/images/logo-mark.png');

type HomeData = {
  subjects: SubjectSummary[];
  due: number;
  fresh: number;
  minutesToday: number;
  /** Study time this week (since Sunday), in hours. Starts from zero each week. */
  hoursWeek: number;
  stats: Stats;
  /** Last 7 days, oldest first: studied that day or not. */
  week: boolean[];
  upcoming: { due: string; n: number }[];
  exams: Subject[];
};

/** The Sunday that starts the current week, as YYYY-MM-DD (local time). */
function weekStart(today: string): string {
  const [y, m, d] = today.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() - date.getDay());
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export default function Home() {
  const db = useSQLiteContext();
  const { settings, s, updateSettings } = useApp();
  const d = useDirection();
  const c = useTheme();
  const [data, setData] = useState<HomeData | null>(null);
  const account = useAccount();
  const totalParts = (data?.subjects ?? []).reduce((n, sub) => n + sub.total, 0);
  const showAiWelcome = useAiWelcome(account.signedIn && aiAvailable() && !settings.aiWelcomeSeen);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      (async () => {
        const today = todayStr();
        const [subjects, dueAll, freshAll, doneToday, reviewedToday, seconds, stats, upcoming, exams, week, weekSeconds] = await Promise.all([
          listSubjects(db, today),
          duePages(db, today),
          countNewPages(db),
          studiedTodayCount(db, today),
          reviewedTodayCount(db, today),
          studySecondsToday(db, today),
          getStats(db, today),
          upcomingReviews(db, today, 7),
          upcomingExams(db, today),
          recentStudyDays(db, today, 7),
          studySecondsSince(db, weekStart(today)),
        ]);
        if (!alive) return;
        // New parts left for today: the daily limit set by the minutes chosen, not everything unstudied.
        const due = dueAll.slice(0, Math.max(0, reviewsPerDay(settings.dailyMinutes) - reviewedToday));
        const fresh = Math.min(freshAll, Math.max(0, newPartsPerDay(settings.dailyMinutes) - doneToday));
        setData({
          subjects,
          due: due.length,
          fresh,
          minutesToday: Math.floor(seconds / 60),
          hoursWeek: Math.round((weekSeconds / 3600) * 10) / 10,
          stats,
          week,
          upcoming,
          // Only exams in the next two weeks are worth a banner.
          exams: exams.filter((e) => (daysToExam(e.exam_date, today) ?? 99) <= 14),
        });
      })();
      return () => {
        alive = false;
      };
    }, [db, settings.dailyMinutes]),
  );

  if (!settings.onboarded) return <Redirect href="/welcome" />;

  const today = todayStr();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? s.goodMorning : s.goodEvening;
  const name = settings.name.trim();
  // Someone who has not studied yet gets the start line, not a line about past reviews.
  const notStarted = (data?.stats.xp ?? 0) === 0 && (data?.minutesToday ?? 0) === 0;
  const cheer = withName(notStarted ? s.newUserCheer : pickForDay(s.encouragements, today), name);
  const minutes = data?.minutesToday ?? 0;
  const maxUpcoming = Math.max(1, ...(data?.upcoming.map((u) => u.n) ?? [1]));

  const action = (opts: {
    icon: IconName;
    tone: 'accent' | 'primary';
    label: string;
    count: number;
    button: string;
    href: '/review' | '/study';
  }) => (
    <Card style={{ flex: 1 }} tone={opts.count ? opts.tone : 'card'}>
      <IconBadge icon={opts.icon} tone={opts.tone} />
      <View>
        {/* No number next to the button (owner's call, 12 Dec). */}
        <Txt variant="heading">{opts.label}</Txt>
      </View>
      <Button
        small
        variant={opts.count ? (opts.tone === 'accent' ? 'accent' : 'primary') : 'ghost'}
        title={opts.button}
        disabled={!opts.count}
        onPress={() => router.push(opts.href)}
      />
      {!opts.count ? (
        <Txt variant="caption" muted>
          {s.nothingLeftToday}
        </Txt>
      ) : null}
    </Card>
  );

  return (
    <Screen>
      {/* The approved logo sits by the app name at the top (owner's call); the name goes in the greeting. */}
      <Row style={{ justifyContent: 'space-between' }}>
        <Image source={LOGO} style={{ width: 48, height: 48 }} contentFit="contain" accessibilityLabel={s.appName} />
        <View style={{ flex: 1 }}>
          <Txt variant="title" numberOfLines={1}>
            {s.appName}
          </Txt>
          <Txt muted variant="caption" numberOfLines={1}>
            {name ? `${greeting}${settings.language === 'ar' ? '،' : ','} ${name}` : greeting}
          </Txt>
        </View>
        <IconButton icon="settings-outline" label={s.settings} onPress={() => router.push('/settings')} />
      </Row>

      <Animated.View entering={FadeInDown.duration(400)}>
        <GradientCard>
          <Txt color="#FFFFFF" variant="heading">
            {cheer}
          </Txt>
          <View style={{ gap: 6 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt color="#FFFFFFDD" variant="caption">
                {s.todayGoal}
              </Txt>
              <Txt color="#FFFFFFDD" variant="caption">
                {s.minutesOf(minutes, settings.dailyMinutes)}
              </Txt>
            </Row>
            <ProgressBar value={minutes / settings.dailyMinutes} color="#FFFFFF" track="#FFFFFF33" />
          </View>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt color="#FFFFFFDD" variant="caption">
              {s.hoursStudied(data?.hoursWeek ?? 0)}
            </Txt>
          </Row>
        </GradientCard>
      </Animated.View>

      {data ? <StreakCard streak={data.stats.streak} week={data.week} /> : null}

      {showAiWelcome ? (
        <Card tone="primary">
          <Row>
            <IconBadge icon="sparkles-outline" tone="primary" size={42} />
            <Txt variant="heading" style={{ flex: 1 }}>
              {s.aiWelcome}
            </Txt>
            <IconButton icon="close" size={34} label={s.cancel} onPress={() => updateSettings({ aiWelcomeSeen: true })} />
          </Row>
        </Card>
      ) : null}

      {firstLessonEnabled() && data ? (
        <Card tone="primary">
          <Row>
            <IconBadge icon="add-circle-outline" tone="primary" size={42} />
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{isBrandNew(totalParts) ? s.firstLessonTitle : s.firstLessonMore}</Txt>
              {isBrandNew(totalParts) ? (
                <Txt variant="caption" muted>
                  {s.firstLessonPrepare}
                </Txt>
              ) : null}
            </View>
          </Row>
          <Row>
            <Button small variant="secondary" icon="camera-outline" title={s.camera} onPress={() => router.push('/subject/new?start=camera')} />
            <Button small variant="secondary" icon="images-outline" title={s.gallery} onPress={() => router.push('/subject/new?start=gallery')} />
            <Button small variant="secondary" icon="document-text-outline" title={s.pdf} onPress={() => router.push('/subject/new?start=pdf')} />
          </Row>
        </Card>
      ) : null}

      {Platform.OS === 'web' && !settings.reminderPrompted ? (
        <Card tone="accent">
          <Row>
            <IconBadge icon="notifications-outline" tone="accent" size={42} />
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{s.reminderPromptTitle}</Txt>
              <Txt variant="caption" muted>
                {s.reminderPromptBody}
              </Txt>
            </View>
            <IconButton
              icon="close"
              size={34}
              label={s.cancel}
              onPress={() => updateSettings({ reminderPrompted: true })}
            />
          </Row>
          <Button
            small
            variant="accent"
            icon="calendar-outline"
            title={s.reminder}
            onPress={() => {
              updateSettings({ reminderPrompted: true });
              router.push('/settings');
            }}
          />
        </Card>
      ) : null}

      {data?.exams.slice(0, 2).map((ex) => {
        const left = daysToExam(ex.exam_date, today) ?? 0;
        return (
          <Card key={ex.id} tone="accent" onPress={() => router.push(`/exam?subject=${ex.id}`)}>
            <Row>
              <IconBadge icon="flash" tone="accent" size={44} />
              <View style={{ flex: 1 }}>
                <Txt variant="heading">{s.examHome(ex.title, left)}</Txt>
                <Txt variant="caption" muted>
                  {s.examCram}
                </Txt>
              </View>
              <Icon name={d.rtl ? 'chevron-back' : 'chevron-forward'} color={c.accent} />
            </Row>
          </Card>
        );
      })}

      {data && data.due === 0 && data.fresh === 0 && data.subjects.length > 0 ? (
        <Card tone="primary">
          <Row>
            <Icon name="checkmark-done-circle" size={26} color={c.primary} />
            <Txt variant="heading" style={{ flex: 1 }}>
              {s.allDone}
            </Txt>
          </Row>
        </Card>
      ) : null}

      <Animated.View entering={FadeInDown.delay(100).duration(400)}>
        <Row align="stretch">
          {action({
            icon: 'repeat',
            tone: 'accent',
            label: s.reviewsDue,
            count: data?.due ?? 0,
            button: s.review,
            href: '/review',
          })}
          {action({
            icon: 'book-outline',
            tone: 'primary',
            label: s.newToday,
            count: data?.fresh ?? 0,
            button: s.study,
            href: '/study',
          })}
        </Row>
      </Animated.View>

      {data?.due ? (
        <Animated.View entering={FadeInDown.delay(150).duration(400)}>
          <Button small variant="ghost" title={s.quickReview} onPress={() => router.push('/review?quick=1')} />
        </Animated.View>
      ) : null}

      {/* "اختبر وثبّت" lives inside each subject now, not on the home page. */}

      <Section
        title={s.mySubjects}
        action={
          <Button small variant="secondary" icon="add" title={s.newSubject} onPress={() => router.push('/subject/new')} />
        }>
        {data && data.subjects.length === 0 ? <Empty icon="camera-outline" text={s.noSubjects} /> : null}
        {data?.subjects.map((sub) => (
          <Card key={sub.id} onPress={() => router.push(`/subject/${sub.id}`)}>
            <Row>
              <IconBadge icon="book-outline" tone="primary" size={40} />
              <View style={{ flex: 1, gap: 2 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Txt variant="heading" style={{ flex: 1 }} numberOfLines={1}>
                    {sub.title}
                  </Txt>
                  {sub.due > 0 ? <Pill tone="accent" text={`${sub.due} ${s.statusDue}`} /> : null}
                </Row>
                <Txt variant="caption" muted>
                  {s.subjectStats(sub.total, sub.fresh, sub.due)}
                </Txt>
              </View>
            </Row>
            <ProgressBar value={sub.total ? (sub.total - sub.fresh) / sub.total : 0} height={6} />
          </Card>
        ))}
      </Section>

      <Section title={s.upcoming}>
        {data && data.upcoming.length === 0 ? (
          <Txt muted variant="caption">
            {s.noUpcoming}
          </Txt>
        ) : (
          <Card>
            <View style={{ flexDirection: d.row, alignItems: 'flex-end', gap: Spacing.two, height: 120 }}>
              {data?.upcoming.map((u) => (
                <View key={u.due} style={{ flex: 1, alignItems: 'center', gap: 4 }}>
                  <Text style={{ color: c.text, fontFamily: Font.semibold, fontSize: 13 }}>{u.n}</Text>
                  <View
                    style={{
                      width: '62%',
                      height: Math.max(6, (u.n / maxUpcoming) * 64),
                      backgroundColor: c.primary,
                      borderRadius: 8,
                      opacity: 0.85,
                    }}
                  />
                  <Text style={{ color: c.textSecondary, fontSize: 10, fontFamily: Font.regular }} numberOfLines={1}>
                    {formatDate(u.due, settings.language)}
                  </Text>
                </View>
              ))}
            </View>
          </Card>
        )}
      </Section>

      <Section title={s.achievements}>
        <View style={{ flexDirection: d.row, flexWrap: 'wrap', gap: Spacing.two }}>
          {ACHIEVEMENTS.map((a) => {
            const got = data ? a.test(data.stats) : false;
            return (
              <View
                key={a.id}
                style={{
                  width: '31%',
                  flexGrow: 1,
                  alignItems: 'center',
                  padding: Spacing.three,
                  gap: 6,
                  borderRadius: 16,
                  backgroundColor: got ? c.accentSoft : c.muted,
                  borderWidth: got ? 1 : 0,
                  borderColor: c.accent,
                  opacity: got ? 1 : 0.6,
                }}>
                <Icon name={got ? (a.icon as IconName) : 'lock-closed-outline'} size={24} color={got ? c.accent : c.textSecondary} />
                <Text style={{ color: c.text, fontSize: 12, textAlign: 'center', fontFamily: Font.medium }}>
                  {s.achievementNames[a.id]}
                </Text>
              </View>
            );
          })}
        </View>
      </Section>
    </Screen>
  );
}

/**
 * Once per account, right after signing in: the note about the 5 free AI uses.
 * Only for an account that has not spent any yet and is not subscribed. No count is shown anywhere else.
 */
function useAiWelcome(wanted: boolean): boolean {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    let alive = true;
    aiAccess().then((a) => alive && setFresh(!!a && !a.subscribed && a.left >= a.total));
    return () => {
      alive = false;
    };
  }, [wanted]);
  return wanted && fresh;
}

/** The streak is the one place that uses a flame colour (owner's call, 12 Dec). */
const FIRE = '#F26B1D';
const FIRE_SOFT = 'rgba(242,107,29,0.14)';

/** Day streak: a tracking card, not a challenge. Shows the run of study days and the last week. */
function StreakCard({ streak, week }: { streak: number; week: boolean[] }) {
  const { s } = useApp();
  const d = useDirection();
  const c = useTheme();
  const studiedToday = week[week.length - 1] ?? false;
  return (
    <Card>
      <Row>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: 16,
            backgroundColor: FIRE_SOFT,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <Icon name="flame" size={25} color={FIRE} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt variant="caption" muted>
            {s.streakTitle}
          </Txt>
          <Txt variant="title">{s.streakDays(streak)}</Txt>
        </View>
      </Row>
      <View style={{ gap: 6 }}>
        <Txt variant="caption" muted>
          {s.streakLast7}
        </Txt>
        {/* Oldest day first, read in the app's direction. */}
        <View style={{ flexDirection: d.row, justifyContent: 'space-between' }}>
          {week.map((done, i) => {
            const isToday = i === week.length - 1;
            return (
              <View
                key={i}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 17,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: done ? FIRE : c.muted,
                  borderWidth: isToday ? 2 : 0,
                  borderColor: FIRE,
                  borderStyle: isToday && !done ? 'dashed' : 'solid',
                }}>
                {done ? <Icon name="flame" size={16} color="#FFFFFF" /> : null}
              </View>
            );
          })}
        </View>
      </View>
      <Txt variant="caption" color={studiedToday ? c.primary : c.textSecondary}>
        {studiedToday ? s.streakTodayDone : s.streakTodayPending}
      </Txt>
    </Card>
  );
}
