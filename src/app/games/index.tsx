import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { Quiz, type QuizOutcome } from '@/components/quiz';
import { useRewards } from '@/components/rewards';
import { Button, Empty, GradientCard, Icon, Pill, ProgressBar, Screen, Txt } from '@/components/ui';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { gamePool, recordGameMiss, type PageWithSubject } from '@/lib/db';
import { XP, ladderPoints, makeRound, shuffle, type SingleRound } from '@/lib/game';
import { pickForDay, withName } from '@/lib/i18n';
import { playSound } from '@/lib/sound';
import { todayStr } from '@/lib/srs';

const ROUND_SIZE = 8;

/** Builds a short hint-ladder session: the weakest parts (the pool comes weakest first), in a mixed order. */
function buildSession(pool: PageWithSubject[]): SingleRound[] {
  const steps: SingleRound[] = [];
  for (const card of pool) {
    if (steps.length >= ROUND_SIZE) break;
    const r = makeRound(card);
    if (r) steps.push(r);
  }
  return shuffle(steps);
}

/** The hint ladder for one subject; it is opened from the subject's own page. */
export default function Games() {
  const params = useLocalSearchParams<{ subject?: string }>();
  const subjectId = Number(params.subject);
  const { s } = useApp();
  if (!Number.isFinite(subjectId) || subjectId <= 0) {
    return (
      <Screen title={s.gamesTitle}>
        <Button title={s.backHome} icon="home-outline" onPress={() => router.back()} />
      </Screen>
    );
  }
  return <Ladder subjectId={subjectId} />;
}

function Ladder({ subjectId }: { subjectId: number }) {
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const { award } = useRewards();
  const c = useTheme();

  const [pool, setPool] = useState<PageWithSubject[] | null>(null);
  const [session, setSession] = useState<{ steps: SingleRound[] } | null>(null);
  const [index, setIndex] = useState(0);
  const [score, setScore] = useState({ right: 0, total: 0 });
  const [run, setRun] = useState(0);

  useEffect(() => {
    let alive = true;
    gamePool(db, subjectId).then((p) => {
      if (alive) setPool(p);
    });
    return () => {
      alive = false;
    };
  }, [db, subjectId]);

  // (Re)start a session whenever the pool or the "again" counter changes.
  useEffect(() => {
    if (!pool) return;
    const built = buildSession(pool);
    // Building is synchronous but cheap; schedule it so the state update happens outside the effect body.
    const t = setTimeout(() => {
      setSession({ steps: built });
      setIndex(0);
      setScore({ right: 0, total: 0 });
    }, 0);
    return () => clearTimeout(t);
  }, [pool, run]);

  /** `points` overrides the usual reward (the hint ladder pays less for each hint). */
  const finishStep = useSingleFlight(async (right: number, total: number, points: number = right * XP.gameCorrect) => {
    const next = { right: score.right + right, total: score.total + total };
    setScore(next);
    if (points > 0) await award(points, 'game');
    if (session && index + 1 >= session.steps.length) {
      playSound('complete');
      if (next.total > 0 && next.right === next.total) await award(XP.gamePerfectBonus, 'game_perfect');
    }
    setIndex((i) => i + 1);
  });

  const title = s.gamesTitle;

  if (!pool) return <Screen title={title}>{null}</Screen>;

  if (pool.length === 0) {
    return (
      <Screen title={title}>
        <Empty icon="game-controller-outline" tone="sky" text={s.nothingToPlay} />
        <Button title={s.backHome} icon="home-outline" onPress={() => router.back()} />
      </Screen>
    );
  }

  if (!session) return <Screen title={title}>{null}</Screen>;

  const step = session.steps[index];

  if (!step) {
    const perfect = score.total > 0 && score.right === score.total;
    return (
      <Screen title={title} contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        <Animated.View entering={ZoomIn.springify()}>
          <GradientCard style={{ alignItems: 'center' }}>
            <Icon name={perfect ? 'trophy' : 'ribbon-outline'} size={56} color="#FFD08A" />
            <Txt variant="title" color="#fff" center>
              {perfect ? s.perfect : s.gameOver}
            </Txt>
            <Txt variant="hero" color="#fff" center>
              {s.score(score.right, score.total)}
            </Txt>
            <Txt color="#ffffffdd" center>
              {withName(pickForDay(s.praise, todayStr(), score.right), settings.name)}
            </Txt>
          </GradientCard>
        </Animated.View>
        <Button icon="refresh" title={s.playAgain} onPress={() => setRun((r) => r + 1)} />
        <Button variant="ghost" icon="home-outline" title={s.backHome} onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen title={title} right={<Pill tone="sky" text={`${index + 1}/${session.steps.length}`} />}>
      <ProgressBar value={index / session.steps.length} color={c.sky} height={6} />
      <Quiz
        key={`${run}-${index}`}
        round={step}
        seconds={settings.answerSeconds}
        onFinish={(o: QuizOutcome) => {
          const right = o.verdict === 'correct' ? 1 : 0;
          // A miss brings the part back in the review sooner.
          if (o.verdict === 'wrong') void recordGameMiss(db, step.cardId);
          const ladder = step.type === 'type' && step.ladder;
          void finishStep(right, 1, ladder ? right * ladderPoints(o.hints) : undefined);
        }}
      />
    </Screen>
  );
}
