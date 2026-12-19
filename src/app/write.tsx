import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Platform, Text, TextInput, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { BreakScreen, useBreaks } from '@/components/break-time';
import { useRewards } from '@/components/rewards';
import { Button, Card, Empty, Pill, ProgressBar, Row, Screen, Txt, haptic, notify } from '@/components/ui';
import { Font, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { HelperError, aiAvailable, aiJudgeMeaning, type MeaningVerdict } from '@/lib/claude-helper';
import { useAccount } from '@/lib/account';
import { useApp, useDirection } from '@/lib/app-context';
import {
  duePages,
  getPage,
  getRecallPrefs,
  logRecall,
  markStudied,
  nextNewPages,
  recordReview,
  type PageWithSubject,
  type RecallPrefs,
} from '@/lib/db';
import { XP } from '@/lib/game';
import { relativeDay } from '@/lib/i18n';
import {
  DEFAULT_PASS,
  combinedPercent,
  firstLetters,
  gradeFromPercent,
  needsMeaningCheck,
  nextLevel,
  scoreRecall,
  splitIntoLines,
  type Level,
  type RecallMode,
  type RecallResult,
  type Token,
} from '@/lib/recall';
import { findVoice, readAloud, stopReading } from '@/lib/speech';
import { ListenSpeed } from '@/components/listen-speed';
import { afterStudy, todayStr } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';
import { getWriteStrings } from '@/lib/write-strings';
import { MAX_RECORD_SECONDS, VoiceError, startRecording, transcribe, voiceAnswerEnabled, type Recording } from '@/lib/voice-answer';

type Item = { page: PageWithSubject; review: boolean };

/** A jump this large in one keystroke is a paste, not typing (swipe keyboards add one word at a time). */
const PASTE_JUMP = 25;

type Phase = 'typing' | 'feedback' | 'aloud' | 'done';

/**
 * Write to memorise: each line of a part is typed three times, with less shown each time
 * (copy it, then from first letters, then from memory). Scoring happens on the device; in
 * 'meaning' subjects an unclear score is checked by Claude automatically.
 *
 * Params: `page` for one part, or `subject` for a session (due reviews first, then one new part).
 */
export default function Write() {
  const params = useLocalSearchParams<{ page?: string; subject?: string }>();
  const db = useSQLiteContext();
  const { settings } = useApp();
  const w = useMemo(() => getWriteStrings(settings.language, settings.gender), [settings.language, settings.gender]);
  const { award } = useRewards();

  const [queue, setQueue] = useState<Item[] | null>(null);
  const [qi, setQi] = useState(0);

  useEffect(() => {
    let alive = true;
    (async () => {
      const today = todayStr();
      let items: Item[] = [];
      if (params.page) {
        const p = await getPage(db, Number(params.page));
        if (p) items = [{ page: p, review: !!p.studied_on }];
      } else {
        const subjectId = params.subject ? Number(params.subject) : undefined;
        const due = (await duePages(db, today, subjectId)).map((page) => ({ page, review: true }));
        // Settle what you already learnt before taking on anything new.
        const fresh = (await nextNewPages(db, 5, subjectId)).filter((p) => p.text.trim()).slice(0, 1);
        items = [...due, ...fresh.map((page) => ({ page, review: false }))];
      }
      if (alive) setQueue(items.filter((it) => it.page.text.trim()));
    })();
    return () => {
      alive = false;
    };
  }, [db, params.page, params.subject]);

  if (!queue) return <Screen title={w.title}>{null}</Screen>;
  const item = queue[qi];
  if (!item) {
    return (
      <Screen title={w.title}>
        <Empty icon="leaf-outline" text={params.page ? w.noText : w.nothingToDo} />
      </Screen>
    );
  }
  return (
    <ItemSession
      key={item.page.id}
      item={item}
      position={queue.length > 1 ? `${qi + 1} / ${queue.length}` : ''}
      hasNext={qi + 1 < queue.length}
      onNext={() => setQi((i) => i + 1)}
      award={award}
    />
  );
}

function ItemSession({
  item,
  position,
  hasNext,
  onNext,
  award,
}: {
  item: Item;
  position: string;
  hasNext: boolean;
  onNext: () => void;
  award: ReturnType<typeof useRewards>['award'];
}) {
  const db = useSQLiteContext();
  const { settings, s } = useApp();
  const { signedIn } = useAccount();
  const w = useMemo(() => getWriteStrings(settings.language, settings.gender), [settings.language, settings.gender]);
  const c = useTheme();
  const d = useDirection();
  const { page, review } = item;

  // A question card: the question stays shown and the whole answer is one thing to write,
  // checked by meaning (whatever the subject's own mode), so the wording can differ.
  const isQa = !!page.qa && !!page.question?.trim();
  const lines = useMemo(() => (isQa ? [page.text.trim()] : splitIntoLines(page.text)), [isQa, page.text]);
  const lang = detectLanguage(page.text);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';

  const [prefs, setPrefs] = useState<RecallPrefs | null>(null);
  const [li, setLi] = useState(0);
  const [level, setLevel] = useState<Level>(review ? 'recall' : 'copy');
  const [input, setInput] = useState('');
  const [phase, setPhase] = useState<Phase>('typing');
  const [result, setResult] = useState<RecallResult | null>(null);
  const [ai, setAi] = useState<MeaningVerdict | 'checking' | 'failed' | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const [outcome, setOutcome] = useState<{ text: string; percent?: number } | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const breaks = useBreaks();
  // Answer by voice: the text came from speech recognition (graded by meaning, audio never kept).
  const [spoken, setSpoken] = useState(false);
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recSecs, setRecSecs] = useState(0);
  const recRef = useRef<Recording | null>(null);
  const canSpeak = useMemo(() => voiceAnswerEnabled(), []);

  useEffect(() => {
    getRecallPrefs(db, page.subject_id).then(setPrefs);
  }, [db, page.subject_id]);
  useEffect(
    () => () => {
      stopReading();
      recRef.current?.cancel();
    },
    [],
  );
  useEffect(() => {
    if (voice !== 'recording') return;
    const started = Date.now();
    const t = setInterval(() => setRecSecs(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(t);
  }, [voice]);

  const line = lines[li] ?? '';
  const mode: RecallMode = isQa ? 'meaning' : (prefs?.mode ?? 'verbatim');
  const pass = isQa ? Math.min(prefs?.pass ?? DEFAULT_PASS.meaning, DEFAULT_PASS.meaning) : (prefs?.pass ?? 90);
  const finalPercent =
    result && ai !== 'checking'
      ? combinedPercent(result.percent, ai && ai !== 'failed' ? ai : null, pass)
      : (result?.percent ?? 0);

  const onChange = (next: string) => {
    if (next.length - input.length > PASTE_JUMP) {
      notify(w.pasteBlocked);
      haptic('error');
      return;
    }
    setInput(next);
    if (!next.trim()) setSpoken(false);
  };

  const stopSpeaking = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    setVoice('transcribing');
    try {
      const clip = await rec.stop();
      const text = clip && clip.seconds >= 0.4 ? await transcribe(clip.wav, lang) : '';
      if (!text) {
        notify(w.heardNothing);
        haptic('error');
      } else {
        setInput(text);
        setSpoken(true);
      }
    } catch (e) {
      notify(w.voiceErrors[e instanceof VoiceError ? e.code : 'busy']);
      haptic('error');
    } finally {
      setVoice('idle');
    }
  };

  const startSpeaking = async () => {
    if (voice !== 'idle') return;
    stopReading();
    setRecSecs(0);
    setVoice('recording');
    try {
      recRef.current = await startRecording(() => void stopSpeaking());
      haptic('light');
    } catch (e) {
      setVoice('idle');
      notify(w.voiceErrors[e instanceof VoiceError ? e.code : 'busy']);
      haptic('error');
    }
  };

  const check = async () => {
    if (!prefs || !input.trim()) return;
    const r = scoreRecall(input, line, mode);
    setResult(r);
    setPhase('feedback');
    let verdict: MeaningVerdict | null = null;
    if (needsMeaningCheck(mode, r.percent, pass, spoken) && aiAvailable() && signedIn) {
      setAi('checking');
      try {
        verdict = await aiJudgeMeaning(line, input, spoken);
        setAi(verdict);
      } catch (e) {
        setAi('failed');
        if (e instanceof HelperError && e.code !== 'network') console.warn('meaning check failed', e.code);
      }
    } else {
      setAi(null);
    }
    const final = combinedPercent(r.percent, verdict, pass);
    haptic(final >= pass ? 'success' : 'error');
    logRecall(db, {
      pageId: page.id,
      line,
      typed: input,
      mode,
      localPercent: r.percent,
      ai: verdict,
      finalPercent: final,
    }).catch(() => {});
  };

  const nextLine = () => {
    breaks.check();
    setInput('');
    setSpoken(false);
    setResult(null);
    setAi(null);
    if (li + 1 < lines.length) {
      setLi(li + 1);
      setLevel(review ? 'recall' : 'copy');
      setPhase('typing');
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      finishItem();
    }
  };

  const proceed = () => {
    if (review) {
      // In a review every line gets one try; a slip has already shown the original in the feedback.
      setScores((list) => [...list, finalPercent]);
      nextLine();
      return;
    }
    const step = nextLevel(level, finalPercent, pass);
    if (step.learnt) {
      setPhase('aloud');
      return;
    }
    setLevel(step.level);
    setInput('');
    setSpoken(false);
    setResult(null);
    setAi(null);
    setPhase('typing');
    setTimeout(() => inputRef.current?.focus(), 50);
  };

  const finishItem = async () => {
    const today = todayStr();
    if (review) {
      // `scores` misses the last line until the state update lands, so add it here.
      const all = [...scores, finalPercent];
      const avg = Math.round(all.reduce((a, b) => a + b, 0) / Math.max(1, all.length));
      const grade = gradeFromPercent(avg, pass);
      await recordReview(db, page, grade, today);
      await award(grade === 'good' ? XP.reviewGood : grade === 'hard' ? XP.reviewHard : XP.reviewAgain, 'review');
      setOutcome({ text: w.doneReview(avg), percent: avg });
    } else {
      if (!page.studied_on) await markStudied(db, page.id, today);
      await award(XP.study, 'study');
      setOutcome({ text: w.doneLearn(relativeDay(afterStudy(today).due, today, s)) });
    }
    setPhase('done');
  };

  const listen = async () => {
    const voice = await findVoice(lang);
    if (!voice) {
      notify(s.noVoice(lang, Platform.OS));
      return;
    }
    readAloud(line, { repeats: 2, speed: settings.listenSpeed, voice });
  };

  if (!prefs) return <Screen title={w.title}>{null}</Screen>;
  if (breaks.onBreak) return <BreakScreen onDone={breaks.resume} />;

  const levelIndex = level === 'copy' ? 0 : level === 'hint' ? 1 : 2;
  const progress = (li + (review ? 0 : levelIndex / 3)) / lines.length;

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={review ? w.reviewTitle : w.title} right={position ? <Pill text={position} /> : undefined}>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="caption" muted numberOfLines={1}>
              {page.subject_title} · {page.label}
            </Txt>
            <Pill tone={review ? 'accent' : 'primary'} text={review ? w.reviewBadge : w.newBadge} />
          </Row>
          <ProgressBar value={phase === 'done' ? 1 : progress} />
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="caption" muted>
              {isQa ? w.answerLabel : w.lineOf(Math.min(li + 1, lines.length), lines.length)}
            </Txt>
            <Txt variant="caption" muted>
              {w.modes[mode]} · {pass}%
            </Txt>
          </Row>
        </Card>

        {phase === 'done' && outcome ? (
          <Animated.View entering={FadeIn}>
            <Card tone={outcome.percent === undefined || outcome.percent >= pass ? 'primary' : 'warning'}>
              <Txt variant="heading" center>
                {outcome.text}
              </Txt>
            </Card>
            <View style={{ height: Spacing.three }} />
            {hasNext ? (
              <Button icon="arrow-forward" title={w.nextItem} onPress={onNext} />
            ) : (
              <Button icon="checkmark-done" title={w.finish} onPress={() => router.back()} />
            )}
          </Animated.View>
        ) : phase === 'aloud' ? (
          <Animated.View entering={FadeIn} style={{ gap: Spacing.three }}>
            <Card tone="accent">
              <Txt variant="heading" center>
                {w.learnt}
              </Txt>
              <Txt variant="reading" center dir={dir}>
                {line}
              </Txt>
            </Card>
            <Card>
              <Txt variant="heading">{w.sayAloudTitle}</Txt>
              <Txt muted>{w.sayAloudBody}</Txt>
              <ListenSpeed />
              <Row gap={Spacing.two}>
                <Button style={{ flex: 1 }} variant="secondary" icon="volume-high-outline" title={w.listen} onPress={listen} />
                <Button style={{ flex: 1 }} icon="mic-outline" title={w.saidIt} onPress={nextLine} />
              </Row>
            </Card>
          </Animated.View>
        ) : (
          <>
            {isQa ? (
              <Card tone="primary">
                <Txt variant="caption" muted>
                  {w.questionLabel}
                </Txt>
                <Txt variant="heading" dir={detectLanguage(page.question) === 'ar' ? 'rtl' : 'ltr'}>
                  {page.question.trim()}
                </Txt>
              </Card>
            ) : null}
            <Card>
              <Txt variant="heading">{w.levels[level]}</Txt>
              <Txt variant="caption" muted>
                {(isQa ? w.qaLevelHint : w.levelHint)[level]}
              </Txt>
              {!review ? (
                <Row gap={Spacing.one}>
                  {[0, 1, 2].map((i) => (
                    <View
                      key={i}
                      style={{
                        flex: 1,
                        height: 5,
                        borderRadius: 3,
                        backgroundColor: i <= levelIndex ? c.primary : c.border,
                      }}
                    />
                  ))}
                </Row>
              ) : null}
              <View
                style={{
                  backgroundColor: c.primarySoft,
                  borderRadius: Radius.medium,
                  padding: Spacing.four,
                  minHeight: 64,
                  justifyContent: 'center',
                }}>
                {level === 'recall' ? (
                  <Txt muted center>
                    {isQa ? w.answerHidden : w.hidden}
                  </Txt>
                ) : (
                  <Txt variant="reading" dir={dir} style={{ textAlign: d.alignFor(dir) }}>
                    {level === 'copy' ? line : firstLetters(line)}
                  </Txt>
                )}
              </View>
            </Card>

            <TextInput
              ref={inputRef}
              value={input}
              onChangeText={onChange}
              editable={phase === 'typing'}
              placeholder={w.placeholder}
              placeholderTextColor={c.textSecondary}
              multiline
              autoFocus
              // Suggestions and autocorrect would type the answer for you.
              autoCorrect={false}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              importantForAutofill="no"
              keyboardType={Platform.OS === 'android' ? 'visible-password' : 'default'}
              contextMenuHidden
              style={{
                color: c.text,
                backgroundColor: c.cardSolid,
                borderColor: c.border,
                borderWidth: 1,
                borderRadius: Radius.medium,
                padding: Spacing.four,
                minHeight: 110,
                fontSize: 19,
                lineHeight: 30,
                textAlignVertical: 'top',
                textAlign: d.alignFor(dir),
                writingDirection: dir,
                fontFamily: Font.regular,
                opacity: phase === 'typing' ? 1 : 0.7,
              }}
            />

            {phase === 'typing' && spoken && input.trim() ? (
              <Txt variant="caption" muted>
                {w.spokenHint}
              </Txt>
            ) : null}

            {phase === 'typing' ? (
              <>
                {canSpeak ? (
                  voice === 'recording' ? (
                    <Button
                      variant="secondary"
                      icon="stop-circle-outline"
                      title={`${w.stopSpeak} · ${w.listening(Math.min(recSecs, MAX_RECORD_SECONDS))}`}
                      onPress={() => void stopSpeaking()}
                    />
                  ) : (
                    <Button
                      variant="secondary"
                      icon="mic-outline"
                      title={voice === 'transcribing' ? w.transcribing : w.speak}
                      onPress={() => void startSpeaking()}
                      disabled={voice !== 'idle'}
                    />
                  )
                ) : null}
                <Button icon="checkmark" title={w.check} onPress={check} disabled={!input.trim() || voice !== 'idle'} />
              </>
            ) : result ? (
              <Feedback
                result={result}
                ai={ai}
                percent={finalPercent}
                pass={pass}
                dir={dir}
                original={line}
                originalLabel={isQa ? w.correctAnswer : w.original}
                level={level}
                review={review}
                onContinue={proceed}
              />
            ) : null}
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}

function Feedback({
  result,
  ai,
  percent,
  pass,
  dir,
  original,
  originalLabel,
  level,
  review,
  onContinue,
}: {
  result: RecallResult;
  ai: MeaningVerdict | 'checking' | 'failed' | null;
  percent: number;
  pass: number;
  dir: 'rtl' | 'ltr';
  original: string;
  originalLabel: string;
  level: Level;
  review: boolean;
  onContinue: () => void;
}) {
  const { settings } = useApp();
  const w = getWriteStrings(settings.language, settings.gender);
  const c = useTheme();
  const d = useDirection();
  const ok = percent >= pass;
  const step = review ? null : nextLevel(level, percent, pass);
  const message = review
    ? null
    : step?.learnt || step?.level !== level
      ? ok
        ? w.passed
        : w.stepBack
      : w.stay;
  const flex = (dir === 'rtl') !== d.rtl ? 'row-reverse' : d.row;

  return (
    <Animated.View entering={FadeIn} style={{ gap: Spacing.three }}>
      <Card tone={ok ? 'primary' : percent >= pass - 20 ? 'warning' : 'danger'}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: Spacing.one }}>
            <Txt variant="heading">{w.gotWords(Math.floor(result.matched), result.total)}</Txt>
            {result.extra > 0 ? (
              <Txt variant="caption" muted>
                {w.extraWords(result.extra)}
              </Txt>
            ) : null}
          </View>
          <Txt variant="hero" color={ok ? c.primary : percent >= pass - 20 ? c.warning : c.danger}>
            {ai === 'checking' ? '…' : `${percent}%`}
          </Txt>
        </Row>

        <View style={{ flexDirection: flex, flexWrap: 'wrap', gap: Spacing.two }}>
          {result.tokens.map((t, i) => (
            <TokenChip key={i} token={t} />
          ))}
        </View>
        <Txt variant="caption" muted>
          {w.legend}
        </Txt>

        {ai === 'checking' ? (
          <Txt variant="caption" muted>
            {w.checkingMeaning}
          </Txt>
        ) : ai === 'failed' ? (
          <Txt variant="caption" muted>
            {w.meaningFailed}
          </Txt>
        ) : ai ? (
          <View style={{ gap: Spacing.one }}>
            <Txt bold color={ai.correct ? c.primary : c.warning}>
              {ai.correct ? w.meaningOk : w.meaningNo} ({ai.percent}%)
            </Txt>
            {ai.note ? <Txt dir={dir}>{ai.note}</Txt> : null}
          </View>
        ) : null}
      </Card>

      {!ok || level !== 'copy' ? (
        <Card>
          <Txt variant="caption" muted>
            {originalLabel}
          </Txt>
          <Txt variant="reading" dir={dir} style={{ textAlign: d.alignFor(dir) }}>
            {original}
          </Txt>
        </Card>
      ) : null}

      {message ? (
        <Txt center muted>
          {message}
        </Txt>
      ) : null}
      <Button
        icon="arrow-forward"
        title={review || ok ? w.next : w.tryAgain}
        onPress={onContinue}
        disabled={ai === 'checking'}
      />
    </Animated.View>
  );
}

function TokenChip({ token }: { token: Token }) {
  const c = useTheme();
  const colors: Record<Token['status'], { fg: string; bg: string }> = {
    right: { fg: c.primary, bg: c.primarySoft },
    near: { fg: c.warning, bg: c.warningSoft },
    wrong: { fg: c.danger, bg: c.dangerSoft },
    extra: { fg: c.danger, bg: 'transparent' },
    missing: { fg: c.textSecondary, bg: 'transparent' },
  };
  const { fg, bg } = colors[token.status];
  const showExpected = (token.status === 'wrong' || token.status === 'near') && token.expected;
  return (
    <View
      style={{
        backgroundColor: bg,
        borderRadius: Radius.small,
        paddingHorizontal: Spacing.two,
        paddingVertical: 2,
        borderWidth: token.status === 'missing' ? 1 : 0,
        borderStyle: 'dashed',
        borderColor: c.border,
        alignItems: 'center',
      }}>
      <Text
        style={{
          color: fg,
          fontFamily: Font.medium,
          fontSize: 17,
          textDecorationLine: token.status === 'extra' ? 'line-through' : 'none',
          opacity: token.status === 'missing' ? 0.7 : 1,
        }}>
        {token.text}
      </Text>
      {showExpected ? (
        <Text style={{ color: c.textSecondary, fontFamily: Font.regular, fontSize: 12 }}>{token.expected}</Text>
      ) : null}
    </View>
  );
}
