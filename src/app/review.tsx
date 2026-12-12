import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { FlipInEasyY, ZoomIn } from 'react-native-reanimated';

import { GoalClock, useStudyClock } from '@/components/goal-clock';
import { KeyTerms } from '@/components/key-terms';
import { PageView } from '@/components/page-view';
import { BreakScreen, useBreaks } from '@/components/break-time';
import { Quiz, gradeFor, type QuizOutcome } from '@/components/quiz';
import { useRewards } from '@/components/rewards';
import {
  Button,
  Card,
  Empty,
  GradientCard,
  Icon,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Txt,
  haptic,
  type IconName,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { duePages, examPages, recordReview, reviewedTodayCount, type PageWithSubject } from '@/lib/db';
import { XP, makeFinishRound, type SingleRound } from '@/lib/game';
import { pickForDay, relativeDay, withName } from '@/lib/i18n';
import { playSound } from '@/lib/sound';
import { afterReview, QUICK_REVIEW_CARDS, reviewsPerDay, todayStr, type Grade } from '@/lib/srs';
import { goHome } from '@/lib/go-home';

export default function Review() {
  const { subject, exam, ids, timer, quick } = useLocalSearchParams<{ subject?: string; exam?: string; ids?: string; timer?: string; quick?: string }>();
  // Quick review: a few of the most important due cards, and the daily limit does not apply.
  const isQuick = quick === '1';
  const subjectId = subject ? Number(subject) : undefined;
  // Exam cram: the whole subject, whatever is due, with breaks.
  const cram = exam === '1' && !!subjectId;
  const breaks = useBreaks(cram);
  const [round, setRound] = useState(1);
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  // Seconds per question from the timer choice page; 0 means no timer. Without it, the setting applies.
  const timerSeconds = timer === undefined ? settings.answerSeconds : Math.max(0, Number(timer) || 0);
  // With a timer choice, the student starts the test from this page.
  const [started, setStarted] = useState(timer === undefined);
  const { award, toast } = useRewards();
  const c = useTheme();
  const seconds = useStudyClock(db);

  // `retry`: a part forgotten earlier in this session, shown once more for practice only.
  const [queue, setQueue] = useState<(PageWithSubject & { retry?: boolean })[] | null>(null);
  const [index, setIndex] = useState(0);
  const [tally, setTally] = useState({ good: 0, hard: 0, again: 0 });
  const [combo, setCombo] = useState(0);
  // Due parts left over after today's limit: they wait for the next days unless the student asks for them.
  const [waiting, setWaiting] = useState(0);
  const [allToday, setAllToday] = useState(false);

  useEffect(() => {
    let alive = true;
    // `ids`: today's parts from the exam plan, in the plan's order.
    const only = ids ? ids.split(',').map(Number).filter(Number.isInteger) : null;
    (async () => {
      const all = await (cram ? examPages(db, subjectId!) : duePages(db, todayStr(), subjectId));
      let list = only ? only.map((id) => all.find((p) => p.id === id)).filter((p): p is PageWithSubject => !!p) : all;
      let rest = 0;
      // Plain reviews keep to the daily limit; the most important and oldest come first (duePages' order).
      if (isQuick && !cram && !only) {
        rest = Math.max(0, list.length - QUICK_REVIEW_CARDS);
        list = list.slice(0, QUICK_REVIEW_CARDS);
      } else if (!cram && !only && !allToday) {
        const left = Math.max(0, reviewsPerDay(settings.dailyMinutes) - (await reviewedTodayCount(db)));
        rest = Math.max(0, list.length - left);
        list = list.slice(0, left);
      }
      if (alive) {
        setQueue(list);
        setWaiting(rest);
        setIndex(0);
      }
    })();
    return () => {
      alive = false;
    };
    // The limit is read once per session; it must not change under the student mid-way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, subjectId, cram, round, ids, allToday, isQuick]);

  const page = queue?.[index];
  const today = todayStr();

  const grade = useSingleFlight(async (g: Grade) => {
    if (!page) return;
    // A forgotten part already waits for tomorrow. Getting it right a minute later is practice:
    // it must not push it days ahead or count as another review.
    if (!page.retry) await recordReview(db, page, g, today);
    setTally((t) => ({ ...t, [g]: t[g] + 1 }));
    if (g === 'again') {
      setCombo(0);
      // Forgotten parts come back once more at the end of this session.
      setQueue((q) => (q ? [...q, { ...page, stage: 0, retry: true }] : q));
    } else {
      const next = g === 'good' ? combo + 1 : 0;
      setCombo(next);
      if (next >= 3 && next % 3 === 0) toast({ icon: 'flame', title: s.combo(next) });
    }
    await award(g === 'good' ? XP.reviewGood : g === 'hard' ? XP.reviewHard : XP.reviewAgain, 'review');
    if (queue && index + 1 >= queue.length && g !== 'again') playSound('complete');
    setIndex((i) => i + 1);
    breaks.check();
  });

  const title = cram ? s.examSession : s.reviewSession;
  if (!queue) return <Screen title={title}>{null}</Screen>;
  if (breaks.onBreak) return <BreakScreen onDone={breaks.resume} />;
  if (!started && queue.length > 0) {
    return (
      <StartCard
        title={title}
        count={queue.length}
        timed={timerSeconds > 0}
        onStart={() => setStarted(true)}
      />
    );
  }

  if (!page) {
    const total = tally.good + tally.hard + tally.again;
    return (
      <Screen title={title} contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        {total > 0 ? (
          <Animated.View entering={ZoomIn.springify()}>
            <GradientCard style={{ alignItems: 'center' }}>
              <Icon name="trophy" size={56} color="#FFD08A" />
              <Txt variant="title" color="#fff" center>
                {withName(pickForDay(s.praise, today, total), settings.name)}
              </Txt>
              <Txt color="#ffffffdd" center>
                {cram ? s.examRoundDone : s.reviewDone}
              </Txt>
              <Txt color="#ffffffdd" center variant="caption">
                {s.reviewSummary(tally.good, tally.hard, tally.again)}
              </Txt>
            </GradientCard>
          </Animated.View>
        ) : waiting > 0 ? null : (
          <Empty icon="sunny-outline" tone="accent" text={s.nothingToReview} />
        )}
        {waiting > 0 ? (
          <Card>
            <Txt center>{s.reviewsWaiting(waiting)}</Txt>
            <Button variant="secondary" icon="repeat" title={s.reviewRestNow} onPress={() => setAllToday(true)} />
          </Card>
        ) : null}
        <GoalClock seconds={seconds} goal={settings.dailyMinutes * 60} />
        {cram && total > 0 ? (
          <Button icon="refresh" title={s.examAgain} onPress={() => setRound((r) => r + 1)} />
        ) : null}
        {/* Games are played inside a subject the student chose, never on a random mix. */}
        {subjectId ? (
          <Button
            variant="secondary"
            icon="school-outline"
            title={s.gamesTitle}
            onPress={() => router.replace(`/games?subject=${subjectId}`)}
          />
        ) : null}
        <Button title={s.backHome} icon="home-outline" onPress={goHome} />
      </Screen>
    );
  }

  return (
    // No "x of 24" in the title (owner's call, 12 Dec); the bar shows how far along it is.
    <Screen title={title}>
      <ProgressBar value={index / queue.length} color={c.accent} />
      {breaks.enabled ? (
        <Txt variant="caption" muted center>
          {s.nextBreak(breaks.minutesLeft())}
        </Txt>
      ) : null}
      <Row style={{ justifyContent: 'space-between' }}>
        <Txt variant="heading" style={{ flex: 1 }} numberOfLines={1}>
          {page.subject_title}
        </Txt>
        <Pill tone="accent" text={page.label} />
      </Row>
      {page.text.trim() ? (
        <TextReview key={`${page.id}-${index}`} page={page} cram={cram} seconds={timerSeconds} onGrade={grade} />
      ) : (
        <FlipReview key={`${page.id}-${index}`} page={page} onGrade={grade} />
      )}
    </Screen>
  );
}

/**
 * Passages are reviewed by reciting the whole part from memory, then revealing it and
 * saying how it went: one blank right does not mean the part is remembered.
 * In the exam cram, word-for-word texts are written out: the opening words are shown
 * and the student types the rest, with less shown as the page gets stronger.
 */
/** The page before a timed or untimed test: the student reads it, then starts. */
function StartCard({
  title,
  count,
  timed,
  onStart,
}: {
  title: string;
  count: number;
  timed: boolean;
  onStart: () => void;
}) {
  const { s } = useApp();
  return (
    <Screen title={title} contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
      <Card style={{ alignItems: 'center', gap: Spacing.three }}>
        <Txt variant="heading" center>
          {s.cardsInSession(count)}
        </Txt>
        <Txt variant="caption" muted center>
          {timed ? s.timerOnNote : s.timerOffNote}
        </Txt>
        <Button title={s.startTest} variant="accent" onPress={onStart} />
      </Card>
    </Screen>
  );
}

function TextReview({
  page,
  cram,
  seconds,
  onGrade,
}: {
  page: PageWithSubject;
  cram: boolean;
  seconds: number;
  onGrade: (g: Grade) => void;
}) {
  const [round] = useState<SingleRound | null>(() =>
    cram && page.subject_mode === 'verbatim' && !page.qa ? makeFinishRound(page, page.stage) : null,
  );
  if (!round) return <FlipReview page={page} onGrade={onGrade} />;
  return (
    <Quiz
      round={round}
      seconds={seconds}
      // Behind a flag while it is tried: a review goes straight to the test, without the look step.
      skipLook={process.env.EXPO_PUBLIC_REVIEW_NO_LOOK === '1'}
      onFinish={(o: QuizOutcome) => onGrade(gradeFor(o))}
    />
  );
}

/** Photos and PDF pages: recall first, then reveal and say how it went. */
function FlipReview({ page, onGrade }: { page: PageWithSubject; onGrade: (g: Grade) => void }) {
  const { s } = useApp();
  const c = useTheme();
  const [revealed, setRevealed] = useState(false);
  const today = todayStr();
  const preview = (g: Grade) =>
    relativeDay(
      afterReview(page.stage, g, today, page.important === 1, page.subject_exam, page.last_reviewed === today ? 2 : 1).due,
      today,
      s,
    );
  // Duas, Quran and poetry are recited from memory as they are, not answered as a question.
  const plain = page.subject_mode === 'verbatim' && !page.qa;
  const question = plain ? '' : page.question.trim();
  const text = page.text.trim();
  const keywords = plain ? '' : page.keywords.trim();
  const hasQuestion = question.length > 0;

  const choose = (g: Grade) => {
    if (g === 'again') {
      playSound('wrong');
      haptic('error');
    } else {
      playSound(g === 'good' ? 'correct' : 'close');
      haptic('success');
    }
    onGrade(g);
  };

  return (
    <View style={{ gap: Spacing.four }}>
      <Animated.View entering={FlipInEasyY.duration(450)}>
        <Card tone="accent" style={{ minHeight: 170, justifyContent: 'center', alignItems: 'center' }}>
          <Icon name={hasQuestion ? 'help-circle-outline' : 'bulb-outline'} size={34} color={c.accent} />
          <Txt variant="title" center>
            {hasQuestion ? question : text ? s.recitePrompt : s.recallPrompt}
          </Txt>
          {!hasQuestion && !keywords && !plain && !text ? (
            <Txt variant="caption" muted center>
              {s.noNotes}
            </Txt>
          ) : null}
        </Card>
      </Animated.View>

      {!revealed ? (
        <Button
          icon="eye-outline"
          title={s.reveal}
          onPress={() => {
            playSound('flip');
            haptic();
            setRevealed(true);
          }}
        />
      ) : (
        <Animated.View entering={FlipInEasyY.duration(450)} style={{ gap: Spacing.four }}>
          {keywords ? (
            <Card tone="primary">
              <Txt variant="caption" muted>
                {s.keywords}
              </Txt>
              <KeyTerms text={keywords} />
            </Card>
          ) : null}
          {text ? (
            <Card>
              {hasQuestion ? (
                <Txt variant="caption" muted>
                  {s.reviewAnswer}
                </Txt>
              ) : null}
              <Txt style={{ lineHeight: 30 }}>{text}</Txt>
            </Card>
          ) : null}
          {page.uri ? <PageView page={page} height={340} /> : null}
          <Txt variant="heading" center>
            {s.howWell}
          </Txt>
          <Row gap={Spacing.two} align="stretch">
            {(
              [
                ['again', 'danger', 'refresh'],
                ['hard', 'warning', 'ellipse-outline'],
                ['good', 'primary', 'checkmark'],
              ] as const
            ).map(([g, variant, icon]) => (
              <View key={g} style={{ flex: 1, gap: 4 }}>
                <Button variant={variant} icon={icon as IconName} title={s[g]} onPress={() => choose(g)} />
                <Txt variant="caption" muted center>
                  {preview(g)}
                </Txt>
              </View>
            ))}
          </Row>
        </Animated.View>
      )}
    </View>
  );
}
