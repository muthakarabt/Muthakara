import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Text, View } from 'react-native';
import Animated, { FadeIn, FadeInDown, ZoomIn } from 'react-native-reanimated';

import { Button, Card, Icon, Input, ProgressBar, Row, Txt, haptic, type IconName } from '@/components/ui';
import { Font, Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp, useDirection } from '@/lib/app-context';
import { LADDER_STEPS, ladderHint, ladderPoints, type SingleRound } from '@/lib/game';
import { pickRandom } from '@/lib/i18n';
import { playSound } from '@/lib/sound';
import { PASS, scoreRecall } from '@/lib/recall';
import { detectLanguage, judge, type Verdict } from '@/lib/text';
import { getWriteStrings } from '@/lib/write-strings';
import { MAX_RECORD_SECONDS, startRecording, transcribe, voiceAnswerEnabled, type Recording } from '@/lib/voice-answer';

export type QuizOutcome = {
  /** Best result reached. */
  verdict: Verdict;
  /** Right on the first try. */
  firstTry: boolean;
  /** Hint ladder: how many hints were used (0 when the round has no ladder). */
  hints: number;
};

/** Maps a test result to a spaced-repetition grade. */
export function gradeFor(o: QuizOutcome): 'good' | 'hard' | 'again' {
  if (o.verdict === 'correct' && o.firstTry && o.hints === 0) return 'good';
  if (o.verdict === 'wrong') return 'again';
  return 'hard';
}

type Feedback = { verdict: Verdict; final: boolean; timeUp?: boolean; text: string; points?: number; detail?: string; missing?: string[] };

function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * One timed question with two chances. Right → "correct", nearly right →
 * "close" with a second try, wrong → "try again" with a second try; after the
 * second miss the answer is shown.
 */
export function Quiz({
  round,
  seconds,
  onFinish,
  successText,
  skipLook,
}: {
  round: SingleRound;
  seconds: number;
  onFinish: (o: QuizOutcome) => void;
  /** Shown on the "next" button after a right answer. */
  successText?: string;
  /** The study session already showed the text ("آخر نظرة"): do not show it again first. */
  skipLook?: boolean;
}) {
  const { s } = useApp();
  const c = useTheme();
  const [attempt, setAttempt] = useState(1);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [left, setLeft] = useState(seconds);
  const [outcome, setOutcome] = useState<QuizOutcome | null>(null);

  // answers
  const [typed, setTyped] = useState('');
  // Answer by voice (behind EXPO_PUBLIC_VOICE_ANSWER): the speech becomes text in the box, which can still be edited.
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const recRef = useRef<Recording | null>(null);
  const { settings } = useApp();
  const w = getWriteStrings(settings.language, settings.gender);
  const canSpeak = voiceAnswerEnabled();
  const [hints, setHints] = useState(0);
  const ladder = !!round.ladder;
  // The ladder first shows the whole text for a short look; the clock starts once it is hidden.
  const [looking, setLooking] = useState(ladder && !skipLook);

  const done = outcome !== null;

  /** For a 'close' answer: how close, and the words still missing, so the student knows what to add. */
  const [recSecs, setRecSecs] = useState(0);
  useEffect(() => {
    if (voice !== 'recording') return;
    const started = Date.now();
    const id = setInterval(() => setRecSecs(Math.floor((Date.now() - started) / 1000)), 500);
    return () => clearInterval(id);
  }, [voice]);

  const stopVoice = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    setVoice('transcribing');
    try {
      const clip = await rec.stop();
      const text = clip && clip.seconds >= 0.4 ? await transcribe(clip.wav, detectLanguage(round.answer)) : '';
      if (text) setTyped(text);
      else haptic('error');
    } catch {
      haptic('error');
    } finally {
      setVoice('idle');
    }
  };

  const startVoice = async () => {
    if (voice !== 'idle') return;
    setRecSecs(0);
    setVoice('recording');
    try {
      recRef.current = await startRecording(() => void stopVoice());
      haptic('light');
    } catch {
      setVoice('idle');
      haptic('error');
    }
  };

  // The words the typed answer is missing, shown as highlighted chips under a 'close' answer.
  const closeWords = (): string[] => {
    if (!typed.trim()) return [];
    const { tokens } = scoreRecall(typed, round.answer, 'verbatim');
    return tokens.filter((t) => t.status === 'missing').map((t) => t.text).slice(0, 6);
  };
  const closeDetail = (): string | undefined => {
    if (!typed.trim()) return undefined;
    const { percent, tokens } = scoreRecall(typed, round.answer, 'verbatim');
    const missing = tokens.filter((t) => t.status === 'missing').map((t) => t.text).slice(0, 6);
    if (missing.length === 0) return s.closeCountOnly(percent);
    return s.closeMissing(percent, missing.join('، '));
  };

  const grade = (verdict: Verdict, timeUp = false) => {
    if (done) return;
    if (verdict === 'correct') {
      haptic('success');
      playSound('correct');
      setFeedback({ verdict, final: true, text: pickRandom(s.correct), points: ladder ? ladderPoints(hints) : undefined });
      setOutcome({ verdict, firstTry: attempt === 1, hints });
      return;
    }
    if (attempt === 1) {
      haptic('error');
      playSound(verdict === 'close' ? 'close' : 'wrong');
      setFeedback({ verdict, final: false, timeUp, text: verdict === 'close' ? s.close : s.wrong, detail: verdict === 'close' ? closeDetail() : undefined, missing: verdict === 'close' ? closeWords() : undefined });
      setAttempt(2);
      setLeft(seconds);
      return;
    }
    haptic('error');
    playSound(verdict === 'close' ? 'close' : 'wrong');
    setFeedback({ verdict, final: true, timeUp, text: verdict === 'close' ? s.close : s.wrongFinal, detail: verdict === 'close' ? closeDetail() : undefined, missing: verdict === 'close' ? closeWords() : undefined });
    setOutcome({ verdict, firstTry: false, hints });
  };

  /** Climbs one step of the hint ladder; the last step shows the answer and ends the round without points. */
  const takeHint = () => {
    if (done || !ladder) return;
    const next = hints + 1;
    setHints(next);
    haptic();
    if (next >= LADDER_STEPS) {
      setFeedback({ verdict: 'wrong', final: true, text: s.ladderRevealed });
      setOutcome({ verdict: 'wrong', firstTry: false, hints: next });
    }
  };

  const onTimeUp = useEffectEvent(() => grade('wrong', true));

  useEffect(() => {
    // seconds <= 0: no timer (the student chose it before the test).
    if (done || looking || seconds <= 0) return;
    const started = Date.now();
    const id = setInterval(() => {
      const remaining = seconds - Math.floor((Date.now() - started) / 1000);
      setLeft(remaining);
      if (remaining <= 0) {
        clearInterval(id);
        onTimeUp();
      }
    }, 250);
    return () => clearInterval(id);
  }, [attempt, done, seconds, looking]);

  const lang = detectLanguage(`${round.before} ${round.answer} ${round.after}`);
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const question = round.prompt;
  const qDir = question && detectLanguage(question) === 'en' ? 'ltr' : 'rtl';
  const wholeAnswer = !round.before && !round.after;
  const finish = !!round.finish;

  // ---------- checking ----------
  const checkTyped = () => {
    if (done || !typed.trim()) return;
    if (round.finish) {
      // Word for word, like the writing practice: the same scoring and the same bar.
      const { percent } = scoreRecall(typed, round.answer, 'verbatim');
      grade(percent >= PASS ? 'correct' : percent >= 60 ? 'close' : 'wrong');
      return;
    }
    grade(judge(typed, round.answer));
  };

  const prompt = round.finish ? s.finishPrompt : wholeAnswer ? s.answerPrompt : s.typePrompt;
  const blank = (filled?: string, ok?: boolean) => (
    <Text
      style={{
        color: ok ? c.primary : c.accent,
        fontFamily: Font.bold,
        backgroundColor: ok ? c.primarySoft : c.accentSoft,
      }}>
      {filled ? ` ${filled} ` : ' ________ '}
    </Text>
  );

  if (looking) {
    return (
      <LookFirst
        question={question}
        qDir={qDir}
        text={`${round.before}${round.answer}${round.after}`.trim()}
        dir={dir}
        onDone={() => setLooking(false)}
      />
    );
  }

  return (
    <View style={{ gap: Spacing.four }}>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          {seconds > 0 ? (
            <Row gap={Spacing.two}>
              <Icon name="timer-outline" size={18} color={left <= 10 && !done ? c.danger : c.textSecondary} />
              <Txt variant="heading" color={left <= 10 && !done ? c.danger : undefined}>
                {formatClock(left)}
              </Txt>
            </Row>
          ) : null}
          <Txt variant="caption" muted>
            {prompt}
          </Txt>
        </Row>
        {seconds > 0 ? (
          <ProgressBar value={left / seconds} height={6} color={left <= 10 ? c.danger : c.primary} />
        ) : null}
      </Card>

      {question ? (
        <Card tone="accent">
          <Row align="flex-start">
            <Icon name="help-circle-outline" size={24} color={c.accent} />
            <Txt variant="heading" dir={qDir} style={{ flex: 1 }}>
              {question}
            </Txt>
          </Row>
        </Card>
      ) : null}

      {wholeAnswer ? null : (
        <Card>
          <Txt variant="reading" dir={dir}>
            {round.before}
            {done ? blank(round.answer, feedback?.verdict === 'correct') : blank()}
            {round.after}
          </Txt>
        </Card>
      )}

      {ladder && !done ? (
        <HintLadder answer={round.answer} passage={round.passage} hints={hints} onHint={takeHint} dir={dir} />
      ) : null}

      {!done ? (
        <View style={{ gap: Spacing.three }}>
          <Input
            value={typed}
            onChangeText={setTyped}
            placeholder={finish ? s.finishPlaceholder : s.typePlaceholder}
            dir={dir}
            autoFocus
            multiline={finish}
            // Suggestions and autocorrect would type the answer for you.
            autoCorrect={!finish}
            spellCheck={!finish}
            style={finish ? { minHeight: 120 } : undefined}
            onSubmitEditing={finish ? undefined : checkTyped}
            returnKeyType={finish ? 'default' : 'done'}
          />
          {canSpeak ? (
            voice === 'recording' ? (
              <Button
                variant="secondary"
                icon="stop-circle-outline"
                title={`${w.stopSpeak} · ${w.listening(Math.min(recSecs, MAX_RECORD_SECONDS))}`}
                onPress={() => void stopVoice()}
              />
            ) : (
              <Button
                variant="secondary"
                icon="mic-outline"
                title={voice === 'transcribing' ? w.transcribing : w.speak}
                onPress={() => void startVoice()}
                disabled={voice !== 'idle'}
              />
            )
          ) : null}
          <Button title={s.check} icon="checkmark" onPress={checkTyped} disabled={!typed.trim()} />
        </View>
      ) : null}

      {feedback ? <FeedbackBanner key={`${attempt}-${feedback.final}`} feedback={feedback} /> : null}

      {done && feedback ? (
        <Animated.View entering={FadeInDown.delay(150)} style={{ gap: Spacing.three }}>
          {feedback.verdict !== 'correct' ? (
            <Card tone="primary">
              <Txt variant="caption" muted>
                {s.theAnswer}
              </Txt>
              <Txt variant="heading" dir={dir}>
                {round.answer}
              </Txt>
            </Card>
          ) : null}
          <Button
            title={feedback.verdict === 'correct' && successText ? successText : s.next}
            icon={feedback.verdict === 'correct' ? 'checkmark-done' : 'arrow-forward'}
            onPress={() => outcome && onFinish(outcome)}
          />
        </Animated.View>
      ) : null}
    </View>
  );
}

function FeedbackBanner({ feedback }: { feedback: Feedback }) {
  const { s } = useApp();
  const d = useDirection();
  const c = useTheme();
  const look: Record<Verdict, { icon: IconName; bg: string; fg: string }> = {
    correct: { icon: 'checkmark-circle', bg: c.primarySoft, fg: c.primary },
    close: { icon: 'ellipse-outline', bg: c.warningSoft, fg: c.warning },
    wrong: { icon: 'refresh-circle', bg: c.dangerSoft, fg: c.danger },
  };
  const l = look[feedback.verdict];
  return (
    <Animated.View
      entering={feedback.verdict === 'correct' ? ZoomIn.springify() : FadeIn}
      style={{
        flexDirection: d.row,
        alignItems: 'center',
        gap: Spacing.three,
        padding: Spacing.four,
        borderRadius: Radius.medium,
        backgroundColor: l.bg,
      }}>
      <Icon name={l.icon} size={28} color={l.fg} />
      <View style={{ flex: 1 }}>
        {feedback.timeUp ? (
          <Txt variant="caption" color={l.fg}>
            {s.timeUp}
          </Txt>
        ) : null}
        <Txt variant="heading" color={l.fg}>
          {feedback.text}
        </Txt>
        {feedback.detail ? (
          <Txt variant="caption" color={l.fg}>
            {feedback.detail}
          </Txt>
        ) : null}
        {feedback.missing?.length ? (
          <Row gap={Spacing.two} style={{ flexWrap: 'wrap' }}>
            {feedback.missing.map((w) => (
              <View
                key={w}
                style={{ paddingHorizontal: 10, paddingVertical: 4, borderRadius: 99, backgroundColor: c.accentSoft ?? c.card }}>
                <Txt variant="caption" color={c.accent}>
                  {w}
                </Txt>
              </View>
            ))}
          </Row>
        ) : null}
      </View>
    </Animated.View>
  );
}

/** The hint ladder: each step shows a little more of the answer and lowers the points for it. */
function HintLadder({
  answer,
  passage,
  hints,
  onHint,
  dir,
}: {
  answer: string;
  passage?: string;
  hints: number;
  onHint: () => void;
  dir: 'rtl' | 'ltr';
}) {
  const { s } = useApp();
  const c = useTheme();
  const next = Math.min(hints, LADDER_STEPS - 1);
  return (
    <Card>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row gap={Spacing.two}>
          <Icon name="bulb-outline" size={20} color={c.accent} />
          <Txt variant="caption" muted>
            {s.ladderPointsNow(ladderPoints(hints))}
          </Txt>
        </Row>
        <Row gap={4}>
          {Array.from({ length: LADDER_STEPS }, (_, i) => (
            <View
              key={i}
              style={{
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: i < hints ? c.accent : c.border,
              }}
            />
          ))}
        </Row>
      </Row>
      {hints > 0 ? (
        <Animated.View entering={FadeIn}>
          <Txt variant="reading" dir={dir}>
            {ladderHint(answer, hints, passage)}
          </Txt>
        </Animated.View>
      ) : null}
      <Button
        small
        variant="ghost"
        icon="bulb-outline"
        title={s.ladderStep(s.ladderSteps[next], ladderPoints(hints + 1))}
        onPress={onHint}
      />
    </Card>
  );
}

/** Seconds the hint ladder shows the whole text before it is hidden. */
export const LOOK_SECONDS = 15;

/** Shows the whole text with a countdown, then hides it; the student may start early. */
function LookFirst({
  question,
  qDir,
  text,
  dir,
  onDone,
}: {
  question?: string;
  qDir: 'rtl' | 'ltr';
  text: string;
  dir: 'rtl' | 'ltr';
  onDone: () => void;
}) {
  const { s } = useApp();
  const c = useTheme();
  const [left, setLeft] = useState(LOOK_SECONDS);
  const finish = useEffectEvent(onDone);

  useEffect(() => {
    const started = Date.now();
    const id = setInterval(() => {
      const remaining = LOOK_SECONDS - Math.floor((Date.now() - started) / 1000);
      setLeft(remaining);
      if (remaining <= 0) {
        clearInterval(id);
        finish();
      }
    }, 250);
    return () => clearInterval(id);
  }, []);

  return (
    <View style={{ gap: Spacing.four }}>
      <Card tone="accent">
        <Row style={{ justifyContent: 'space-between' }}>
          <Row gap={Spacing.two}>
            <Icon name="eye-outline" size={20} color={c.accent} />
            <Txt variant="heading">{s.lookFirst}</Txt>
          </Row>
          <Txt variant="title" color={c.accent}>
            {Math.max(0, left)}
          </Txt>
        </Row>
        <ProgressBar value={Math.max(0, left) / LOOK_SECONDS} height={6} color={c.accent} />
        <Txt variant="caption" muted>
          {s.lookFirstHint}
        </Txt>
      </Card>
      {question ? (
        <Card>
          <Row align="flex-start">
            <Icon name="help-circle-outline" size={24} color={c.accent} />
            <Txt variant="heading" dir={qDir} style={{ flex: 1 }}>
              {question}
            </Txt>
          </Row>
        </Card>
      ) : null}
      <Card>
        <Txt variant="reading" dir={dir}>
          {text}
        </Txt>
      </Card>
      <Button title={s.lookFirstStart} icon="create-outline" onPress={onDone} />
    </View>
  );
}
