import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';

import { Quiz, type QuizOutcome } from '@/components/quiz';
import { useRewards } from '@/components/rewards';
import { Button, Card, Empty, GradientCard, Icon, IconBadge, Pill, ProgressBar, Row, Screen, Txt } from '@/components/ui';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { useTheme } from '@/hooks/use-theme';
import { useApp, useDirection } from '@/lib/app-context';
import { gamePool, playableSubjects, type PageWithSubject } from '@/lib/db';
import { XP, ladderPoints, makeRound, shuffle, type SingleRound } from '@/lib/game';
import { pickForDay, withName } from '@/lib/i18n';
import { playSound } from '@/lib/sound';
import { todayStr } from '@/lib/srs';

const ROUND_SIZE = 8;

/** Builds a short hint-ladder session from the user's own text. */
function buildSession(pool: PageWithSubject[]): SingleRound[] {
  const steps: SingleRound[] = [];
  for (const card of shuffle(pool)) {
    if (steps.length >= ROUND_SIZE) break;
    const r = makeRound(card);
    if (r) steps.push(r);
  }
  return steps;
}

/**
 * The hint ladder. Opened from a subject it plays that subject; opened from the home screen
 * it first asks which subject, so the student always picks what to practise (never a random mix).
 */
export default function Games() {
  const params = useLocalSearchParams<{ subject?: string }>();
  const subjectId = params.subject ? Number(params.subject) : NaN;
  return Number.isFinite(subjectId) && subjectId > 0 ? <Ladder subjectId={subjectId} /> : <PickSubject />;
}

/** The list of subjects with something to play; tapping one starts the ladder on it. */
function PickSubject() {
  const db = useSQLiteContext();
  const { s } = useApp();
  const d = useDirection();
  const c = useTheme();
  const [subjects, setSubjects] = useState<{ id: number; title: string; playable: number }[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let alive = true;
      playableSubjects(db).then((rows) => {
        if (alive) setSubjects(rows);
      });
      return () => {
        alive = false;
      };
    }, [db]),
  );

  if (!subjects) return <Screen title={s.gamesTitle}>{null}</Screen>;

  if (subjects.length === 0) {
    return (
      <Screen title={s.gamesTitle}>
        <Empty icon="game-controller-outline" tone="sky" text={s.nothingToPlay} />
        <Button title={s.backHome} icon="home-outline" onPress={() => router.back()} />
      </Screen>
    );
  }

  return (
    <Screen title={s.gamesTitle}>
      <Txt variant="heading">{s.pickSubjectToPlay}</Txt>
      <Txt variant="caption" muted>
        {s.gamesHint}
      </Txt>
      {subjects.map((sub) => (
        <Card key={sub.id} onPress={() => router.push(`/games?subject=${sub.id}`)}>
          <Row>
            <IconBadge icon="book-outline" tone="sky" size={40} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt variant="heading" numberOfLines={1}>
                {sub.title}
              </Txt>
              <Txt variant="caption" muted>
                {s.playableParts(sub.playable)}
              </Txt>
            </View>
            <Icon name={d.rtl ? 'chevron-back' : 'chevron-forward'} color={c.sky} />
          </Row>
        </Card>
      ))}
    </Screen>
  );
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
          const ladder = step.type === 'type' && step.ladder;
          void finishStep(right, 1, ladder ? right * ladderPoints(o.hints) : undefined);
        }}
      />
    </Screen>
  );
}
