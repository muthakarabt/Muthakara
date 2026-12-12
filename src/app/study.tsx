import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, SlideInRight, ZoomIn } from 'react-native-reanimated';

import { BreakScreen, useBreaks } from '@/components/break-time';
import { GoalClock, useStudyClock } from '@/components/goal-clock';
import { PageView } from '@/components/page-view';
import { Quiz, type QuizOutcome } from '@/components/quiz';
import { ExplainCard } from '@/components/explain-card';
import { useRewards } from '@/components/rewards';
import {
  Button,
  Card,
  Empty,
  GradientCard,
  Icon,
  Input,
  Pill,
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
import {
  getPage,
  markStudied,
  nextNewPages,
  studiedTodayCount,
  updatePageNotes,
  type PageWithSubject,
} from '@/lib/db';
import { XP, makeRound, type SingleRound } from '@/lib/game';
import { pickForDay, withName } from '@/lib/i18n';
import { splitPoints } from '@/lib/points';
import { playSound } from '@/lib/sound';
import { findVoice, readAloud, stopReading } from '@/lib/speech';
import { ListenSpeed } from '@/components/listen-speed';
import { newPartsPerDay, todayStr } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';
import { goHome } from '@/lib/go-home';

/** Parts added each time the student asks to study past today's limit. */
const EXTRA_BATCH = 3;

export default function Study() {
  const { subject } = useLocalSearchParams<{ subject?: string }>();
  const subjectId = subject ? Number(subject) : undefined;
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const { award } = useRewards();

  const [queue, setQueue] = useState<PageWithSubject[] | null>(null);
  const [index, setIndex] = useState(0);
  const breaks = useBreaks();
  const [studied, setStudied] = useState(0);
  const [stopped, setStopped] = useState(false);
  const seconds = useStudyClock(db);
  // Batches studied past today's limit, when the student asks for more (each batch is a few parts).
  const [extra, setExtra] = useState(0);
  const [moreLeft, setMoreLeft] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const left = Math.max(0, newPartsPerDay(settings.dailyMinutes) - (await studiedTodayCount(db)));
      const limit = extra > 0 ? EXTRA_BATCH : left;
      const list = await nextNewPages(db, limit + 1, subjectId);
      if (!alive) return;
      setMoreLeft(list.length > limit);
      setQueue(list.slice(0, limit));
      setIndex(0);
      setStudied(0);
    })();
    return () => {
      alive = false;
    };
    // The limit is read once per session; it must not change under the student mid-way.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, subjectId, extra]);

  const page = stopped ? undefined : queue?.[index];

  // The user may add text to the current page from its details screen; pick that up on return.
  const currentId = page?.id;
  useFocusEffect(
    useCallback(() => {
      if (!currentId) return;
      getPage(db, currentId).then((fresh) => {
        if (fresh) setQueue((q) => q?.map((p) => (p.id === fresh.id ? fresh : p)) ?? q);
      });
    }, [db, currentId]),
  );

  const finishPage = useSingleFlight(async (opts: { notes?: { keywords: string; question: string }; correct?: boolean }) => {
    if (!page) return;
    if (opts.notes) await updatePageNotes(db, page.id, opts.notes);
    await markStudied(db, page.id, todayStr());
    haptic('success');
    await award(XP.study + (opts.correct ? XP.testCorrect : 0), 'study');
    setStudied((n) => n + 1);
    if (queue && index + 1 >= queue.length) playSound('complete');
    setIndex((i) => i + 1);
    breaks.check();
  });

  if (!queue) return <Screen title={s.studySession}>{null}</Screen>;
  if (breaks.onBreak && page) return <BreakScreen onDone={breaks.resume} />;

  // Session finished, stopped, or nothing to do.
  if (!page) {
    return (
      <Screen title={s.studySession} contentStyle={{ flexGrow: 1, justifyContent: 'center' }}>
        {studied > 0 ? (
          <Animated.View entering={ZoomIn.springify()}>
            <GradientCard style={{ alignItems: 'center' }}>
              <Icon name="sparkles" size={56} color="#FFD08A" />
              <Txt variant="title" color="#fff" center>
                {withName(pickForDay(s.praise, todayStr(), studied), settings.name)}
              </Txt>
              <Txt color="#ffffffdd" center>
                {s.studiedParts(studied)}
              </Txt>
              <Pill tone="light" icon="star" text={s.xpGained(studied * XP.study)} />
            </GradientCard>
          </Animated.View>
        ) : moreLeft ? (
          <Empty icon="leaf-outline" text={s.dailyNewDone(newPartsPerDay(settings.dailyMinutes))} />
        ) : (
          <Empty icon="leaf-outline" text={s.nothingToStudy} />
        )}
        {!stopped && moreLeft && index >= queue.length ? (
          <Button variant="secondary" icon="add-circle-outline" title={s.studyMore} onPress={() => setExtra((e) => e + 1)} />
        ) : null}
        <GoalClock seconds={seconds} goal={settings.dailyMinutes * 60} />
        {stopped && queue.length > index ? (
          <Button variant="secondary" icon="play" title={s.study} onPress={() => setStopped(false)} />
        ) : null}
        <Button title={s.backHome} icon="home-outline" onPress={goHome} />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={s.studySession}>
        <GoalClock seconds={seconds} goal={settings.dailyMinutes * 60} />
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="heading" style={{ flex: 1 }} numberOfLines={1}>
            {page.subject_title}
          </Txt>
          <Pill text={page.label} />
        </Row>
        {page.text.trim() ? (
          <TextCard key={`${page.id}-${page.text.length}`} page={page} onDone={(o) => finishPage({ correct: o.verdict === 'correct' })} />
        ) : (
          <NotesCard key={`${page.id}-${page.text.length}`} page={page} onDone={(notes) => finishPage({ notes })} />
        )}
        {studied > 0 || index > 0 ? (
          <Button
            variant="ghost"
            small
            icon="pause-circle-outline"
            title={s.stopHere}
            onPress={() => {
              stopReading();
              setStopped(true);
            }}
          />
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}

type Phase = 'listen' | 'look' | 'test';

/** A passage: listen to it, take a last look, then a quick timed test. */
function TextCard({
  page,
  onDone,
}: {
  page: PageWithSubject;
  onDone: (o: QuizOutcome) => void;
}) {
  const { s, settings } = useApp();
  const c = useTheme();
  const [phase, setPhase] = useState<Phase>('listen');
  const [repeat, setRepeat] = useState(0);
  const [listenRun, setListenRun] = useState(0);
  const speedRef = useRef(settings.listenSpeed);
  useEffect(() => {
    speedRef.current = settings.listenSpeed;
  }, [settings.listenSpeed]);
  const [noVoice, setNoVoice] = useState(false);
  const [voiceReady, setVoiceReady] = useState(false);
  const [round, setRound] = useState<SingleRound | null>(null);
  const answer = page.text.trim();
  const question = page.qa ? page.question.trim() : '';
  // A question card is read aloud as the question followed by its answer.
  const text = question ? `${question}\n${answer}` : answer;
  const lang = detectLanguage(answer);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  useEffect(() => {
    if (phase !== 'listen') return;
    let alive = true;
    let stop = () => {};
    findVoice(lang).then((voice) => {
      if (!alive) return;
      if (!voice) {
        setNoVoice(true);
        setPhase('look');
        return;
      }
      setVoiceReady(true);
      stop = readAloud(text, {
        repeats: settings.listenRepeats,
        // Read live: a speed change applies from the next part, and the reading carries on.
        speed: () => speedRef.current,
        voice,
        onRepeat: (i) => alive && setRepeat(i),
        onDone: () => {
          if (alive) setPhase('look');
        },
      });
    });
    return () => {
      alive = false;
      stop();
    };
  }, [phase, listenRun, lang, text, settings.listenRepeats]);

  const startTest = () => {
    stopReading();
    const r = makeRound(page);
    if (!r) {
      // Too short to test: count it as studied.
      onDone({ verdict: 'correct', firstTry: true, hints: 0 });
      return;
    }
    playSound('flip');
    setRound(r);
    setPhase('test');
  };

  const steps: { key: Phase; label: string; icon: IconName }[] = [
    { key: 'listen', label: s.stepListen, icon: 'volume-high-outline' },
    { key: 'look', label: s.stepLook, icon: 'eye-outline' },
    { key: 'test', label: s.stepTest, icon: 'checkmark-circle-outline' },
  ];
  const at = steps.findIndex((x) => x.key === phase);

  return (
    <Animated.View entering={SlideInRight.duration(300)} style={{ gap: Spacing.four }}>
      <Row gap={Spacing.two}>
        {steps.map((st, i) => (
          <View
            key={st.key}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              paddingVertical: 6,
              borderRadius: 99,
              backgroundColor: i === at ? c.primary : i < at ? c.primarySoft : c.card,
            }}>
            <Icon name={st.icon} size={14} color={i === at ? c.primaryText : c.primary} />
            <Txt variant="caption" color={i === at ? c.primaryText : c.primary}>
              {st.label}
            </Txt>
          </View>
        ))}
      </Row>

      {phase === 'test' && round ? (
        <Quiz round={round} seconds={settings.answerSeconds} onFinish={onDone} successText={s.memorized} skipLook />
      ) : (
        <>
          <Card style={{ paddingVertical: Spacing.five }}>
            {phase === 'listen' ? (
              <Animated.View entering={FadeIn} style={{ alignItems: 'center', gap: Spacing.two }}>
                <Icon name="volume-high" size={30} color={c.primary} />
                <Txt variant="caption" muted center>
                  {!voiceReady
                    ? s.preparingVoice
                    : `${s.listenHint}${repeat ? ` · ${repeat}/${settings.listenRepeats}` : ''}`}
                </Txt>
              </Animated.View>
            ) : (
              <Txt variant="caption" muted center>
                {s.lookHint}
              </Txt>
            )}
            {question ? (
              <Row align="flex-start">
                <Icon name="help-circle-outline" color={c.accent} />
                <Txt variant="heading" dir={detectLanguage(question) === 'en' ? 'ltr' : 'rtl'} style={{ flex: 1 }}>
                  {question}
                </Txt>
              </Row>
            ) : null}
            <Txt variant="reading" dir={dir}>
              {splitPoints(answer)}
            </Txt>
          </Card>
          {phase === 'look' && page.explain ? <ExplainCard text={page.explain} /> : null}
          {/* The memorising steps moved to "اختبر وثبّت" inside the subject (owner's call, 12 Dec). */}
          {noVoice ? (
            <Card tone="warning">
              <Txt variant="caption">{s.noVoice(lang, Platform.OS)}</Txt>
            </Card>
          ) : null}
          {phase === 'listen' ? (
            <>
              <ListenSpeed />
              <Button variant="ghost" icon="play-skip-forward-outline" title={s.skip} onPress={() => {
                stopReading();
                setPhase('look');
              }} />
            </>
          ) : (
            <Animated.View entering={FadeInDown} style={{ gap: Spacing.two }}>
              <Button icon="checkmark-circle-outline" title={s.readyForTest} onPress={startTest} />
              {!noVoice ? (
                <>
                  <ListenSpeed />
                  <Button
                    variant="ghost"
                    icon="refresh"
                    title={s.listenAgain}
                    onPress={() => {
                      setRepeat(0);
                      setListenRun((n) => n + 1);
                      setPhase('listen');
                    }}
                  />
                </>
              ) : null}
            </Animated.View>
          )}
        </>
      )}
    </Animated.View>
  );
}

/** A photo or PDF page without text: read it and jot down key words and a question. */
function NotesCard({
  page,
  onDone,
}: {
  page: PageWithSubject;
  onDone: (notes: { keywords: string; question: string }) => Promise<void>;
}) {
  const { s } = useApp();
  const c = useTheme();
  const [keywords, setKeywords] = useState(page.keywords);
  const [question, setQuestion] = useState(page.question);
  const [saving, setSaving] = useState(false);

  const done = async () => {
    setSaving(true);
    try {
      await onDone({ keywords: keywords.trim(), question: question.trim() });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Animated.View entering={SlideInRight.duration(300)} style={{ gap: Spacing.four }}>
      <PageView page={page} />
      <Card tone="sky">
        <Row align="flex-start">
          <Icon name="bulb-outline" color={c.sky} />
          <Txt variant="caption" style={{ flex: 1 }}>
            {s.studyHint}
          </Txt>
        </Row>
        <Button
          small
          variant="ghost"
          icon="text-outline"
          title={s.addText}
          onPress={() => router.push(`/page/${page.id}`)}
        />
      </Card>
      <Input label={s.keywords} placeholder={s.keywordsPlaceholder} value={keywords} onChangeText={setKeywords} multiline />
      <Input label={s.question} placeholder={s.questionPlaceholder} value={question} onChangeText={setQuestion} />
      <Button title={s.doneWithPage} icon="checkmark" onPress={done} loading={saving} />
    </Animated.View>
  );
}
