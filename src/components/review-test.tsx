/**
 * Review first: the student reads the question with its answer under it, then is tested on the
 * question alone (types it, or answers by voice). Then sees their mistakes highlighted, and the
 * grade follows from the score. A wrong answer shows the original after the attempt; a partly
 * right one shows only the missing words. A page without a question gets one from Claude, which
 * leaves it empty for the Quran and duaas (learnt by repetition only).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { TokenChip } from '@/components/token-chip';
import { Button, Card, Icon, Input, Row, Txt, haptic } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAccount } from '@/lib/account';
import { useApp, useDirection } from '@/lib/app-context';
import { aiAvailable, aiJudgeMeaning, aiNotes, type MeaningVerdict } from '@/lib/claude-helper';
import type { PageWithSubject } from '@/lib/db';
import { DEFAULT_PASS, combinedPercent, needsMeaningCheck, reviewGrade, scoreRecall, type RecallResult } from '@/lib/recall';
import { playSound } from '@/lib/sound';
import type { Grade } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';
import { VoiceError, startRecording, transcribe, voiceAnswerEnabled, type Recording } from '@/lib/voice-answer';
import { getWriteStrings } from '@/lib/write-strings';

/** Whether a page can be reviewed this way: it has text to check an answer against. */
export function canTest(page: PageWithSubject): boolean {
  return page.text.trim().split(/\s+/).length >= 2;
}

type Checked = { result: RecallResult; percent: number; grade: Grade; ai: MeaningVerdict | null };

export function ReviewTest({
  page,
  onGrade,
  onQuick,
}: {
  page: PageWithSubject;
  onGrade: (g: Grade) => void;
  /** The old way: reveal and rate yourself. */
  onQuick: () => void;
}) {
  const { s, settings } = useApp();
  const c = useTheme();
  const d = useDirection();
  const { signedIn } = useAccount();
  const w = useMemo(() => getWriteStrings(settings.language, settings.gender), [settings.language, settings.gender]);
  const answer = page.text.trim();
  const storedQuestion = page.qa ? page.question.trim() : '';
  const [madeQuestion, setMadeQuestion] = useState('');
  // Claude left the question empty on purpose (Quran, duas): say so to the student.
  const [noQuestion, setNoQuestion] = useState(false);
  const question = storedQuestion || madeQuestion;
  // School: the answer must be word for word. University: a question is judged by meaning
  // (understanding); passages follow the subject's own mode.
  const mode = settings.profile === 'school' ? 'verbatim' : question ? 'meaning' : (page.subject_mode ?? 'verbatim');
  const pass = DEFAULT_PASS[mode];
  const dir = detectLanguage(answer) === 'ar' ? 'rtl' : 'ltr';
  const lang = settings.language === 'en' ? 'en' : 'ar';

  const [typed, setTyped] = useState('');
  const [reading, setReading] = useState(true);
  // Reading first is no longer a penalty: the grade is not capped.
  const looked = false;
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);

  // Voice answer: speech turned into text, then graded like typed text (audio is never kept).
  const [voice, setVoice] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recSecs, setRecSecs] = useState(0);
  const [voiceNote, setVoiceNote] = useState('');
  const [spoken, setSpoken] = useState(false);
  const recRef = useRef<Recording | null>(null);
  const canSpeak = useMemo(() => voiceAnswerEnabled(), []);

  // A page without a question gets one from Claude, which also decides when a text is learnt by repetition only (Quran, duas).
  useEffect(() => {
    if (storedQuestion || !aiAvailable() || !signedIn) return;
    let live = true;
    aiNotes(answer)
      .then((r) => {
        if (!live) return;
        if (r.question.trim()) setMadeQuestion(r.question.trim());
        else setNoQuestion(true);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [answer, storedQuestion, signedIn]);

  useEffect(
    () => () => {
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

  const stopSpeaking = async () => {
    const rec = recRef.current;
    recRef.current = null;
    if (!rec) return;
    setVoice('transcribing');
    try {
      const clip = await rec.stop();
      const text = clip && clip.seconds >= 0.4 ? await transcribe(clip.wav, lang) : '';
      if (!text) {
        setVoiceNote(w.heardNothing);
      } else {
        setTyped(text);
        setSpoken(true);
        setVoiceNote('');
      }
    } catch (e) {
      setVoiceNote(w.voiceErrors[e instanceof VoiceError ? e.code : 'busy']);
    } finally {
      setVoice('idle');
    }
  };

  const startSpeaking = async () => {
    if (voice !== 'idle') return;
    setVoiceNote('');
    setRecSecs(0);
    setVoice('recording');
    try {
      recRef.current = await startRecording(() => void stopSpeaking());
      haptic('light');
    } catch (e) {
      setVoice('idle');
      setVoiceNote(w.voiceErrors[e instanceof VoiceError ? e.code : 'busy']);
    }
  };

  const check = async (gaveUp = false) => {
    const result = scoreRecall(gaveUp ? '' : typed, answer, mode);
    let ai: MeaningVerdict | null = null;
    if (!gaveUp && needsMeaningCheck(mode, result.percent, pass) && aiAvailable() && signedIn) {
      setChecking(true);
      try {
        ai = await aiJudgeMeaning(answer, typed, spoken);
      } catch {
        ai = null;
      } finally {
        setChecking(false);
      }
    }
    const percent = combinedPercent(result.percent, ai, pass);
    const grade = reviewGrade(percent, pass, looked);
    if (grade === 'again') {
      playSound('wrong');
      haptic('error');
    } else {
      playSound(grade === 'good' ? 'correct' : 'close');
      haptic('success');
    }
    setChecked({ result, percent, grade, ai });
  };

  if (checked) {
    const tone = checked.grade === 'good' ? 'primary' : checked.grade === 'hard' ? 'warning' : 'danger';
    const color = checked.grade === 'good' ? c.primary : checked.grade === 'hard' ? c.warning : c.danger;
    const missing = checked.result.tokens.filter((t) => t.status === 'missing').map((t) => t.text);
    return (
      <Animated.View entering={FadeIn} style={{ gap: Spacing.three }}>
        <Card tone={tone}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="heading" style={{ flex: 1 }}>
              {s.reviewResult[checked.grade]}
            </Txt>
            <Txt variant="hero" color={color}>{`${checked.percent}%`}</Txt>
          </Row>
          {checked.ai?.note ? <Txt dir={dir}>{checked.ai.note}</Txt> : null}
        </Card>
        <Card>
          <Txt variant="caption" muted>
            {s.reviewMistakes}
          </Txt>
          <View style={{ flexDirection: (dir === 'rtl') !== d.rtl ? 'row-reverse' : d.row, flexWrap: 'wrap', gap: Spacing.two }}>
            {checked.result.tokens.map((t, i) => (
              <TokenChip key={i} token={t} />
            ))}
          </View>
          <Txt variant="caption" muted>
            {s.reviewLegend}
          </Txt>
        </Card>
        {checked.grade === 'hard' && missing.length > 0 ? (
          <Card>
            <Txt dir={dir}>{`${w.missingLabel} ${missing.join(' ')}`}</Txt>
          </Card>
        ) : null}
        {checked.grade === 'again' ? (
          <Card>
            <Txt variant="caption" muted>
              {s.reviewOriginal}
            </Txt>
            <Txt variant="reading" dir={dir} style={{ textAlign: d.alignFor(dir) }}>
              {answer}
            </Txt>
          </Card>
        ) : null}
        {mode === 'verbatim' && checked.grade !== 'good' ? (
          <Txt variant="caption" center>
            {w.editInWriting}
          </Txt>
        ) : null}
        <Button icon="arrow-forward" title={s.reviewNext} onPress={() => onGrade(checked.grade)} />
      </Animated.View>
    );
  }

  if (reading) {
    return (
      <Animated.View entering={FadeInDown} style={{ gap: Spacing.three }}>
        {question ? (
          <Card tone="accent" style={{ alignItems: 'center' }}>
            <Icon name="help-circle-outline" size={30} color={c.accent} />
            <Txt variant="title" center dir={dir}>
              {question}
            </Txt>
          </Card>
        ) : null}
        <Card>
          <Txt variant="caption" muted>
            {s.reviewOriginal}
          </Txt>
          <Txt variant="reading" dir={dir} style={{ textAlign: d.alignFor(dir) }}>
            {answer}
          </Txt>
        </Card>
        {noQuestion && !storedQuestion ? (
          <Txt variant="caption" muted center>
            {w.noQuestions}
          </Txt>
        ) : null}
        <Button icon="arrow-forward" title={s.reviewHideTest} onPress={() => setReading(false)} />
      </Animated.View>
    );
  }

  return (
    <Animated.View entering={FadeInDown} style={{ gap: Spacing.three }}>
      <Card tone="accent" style={{ alignItems: 'center' }}>
        <Icon name={question ? 'help-circle-outline' : 'create-outline'} size={30} color={c.accent} />
        <Txt variant="title" center dir={dir}>
          {question || s.reviewWritePrompt}
        </Txt>
      </Card>

      <Input
        value={typed}
        onChangeText={(t) => {
          setTyped(t);
          if (!t.trim()) setSpoken(false);
        }}
        placeholder={s.reviewTypeHere}
        multiline
        dir={dir}
        style={{ minHeight: 110, textAlignVertical: 'top' }}
      />
      {spoken ? (
        <Txt variant="caption" muted center>
          {w.spokenHint}
        </Txt>
      ) : null}
      {voice === 'recording' ? (
        <Txt variant="caption" center>
          {w.listening(recSecs)}
        </Txt>
      ) : null}
      {voice === 'transcribing' ? (
        <Txt variant="caption" center>
          {w.transcribing}
        </Txt>
      ) : null}
      {voiceNote ? (
        <Txt variant="caption" center>
          {voiceNote}
        </Txt>
      ) : null}
      {canSpeak ? (
        <Button
          small
          variant="secondary"
          icon="mic-outline"
          title={voice === 'recording' ? w.stopSpeak : w.speak}
          disabled={voice === 'transcribing'}
          onPress={() => (voice === 'recording' ? void stopSpeaking() : void startSpeaking())}
        />
      ) : null}
      <Button
        icon="checkmark"
        title={s.reviewCheck}
        loading={checking}
        disabled={typed.trim().length === 0}
        onPress={() => check()}
      />
      <Row gap={Spacing.two}>
        <View style={{ flex: 1 }}>
          <Button small variant="ghost" icon="help-outline" title={s.reviewDontKnow} onPress={() => check(true)} />
        </View>
      </Row>
      <Button small variant="ghost" title={s.reviewQuick} onPress={onQuick} />
    </Animated.View>
  );
}
