/**
 * Review first: the student reads the answer, then is tested on the question alone (types it),
 * then sees their mistakes highlighted, and the grade follows from the score. The original is shown
 * after the attempt only when the answer was not fully right.
 * Question cards are graded by meaning (Claude decides unclear answers, without spending a
 * free use); passages follow the subject's mode (word for word or meaning).
 * A small "I recited it in my head" button keeps the old quick way: reveal, then rate.
 */
import { useState } from 'react';
import { View } from 'react-native';
import Animated, { FadeIn, FadeInDown } from 'react-native-reanimated';

import { TokenChip } from '@/components/token-chip';
import { Button, Card, Icon, Input, Row, Txt, haptic } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useAccount } from '@/lib/account';
import { useApp, useDirection } from '@/lib/app-context';
import { aiAvailable, aiJudgeMeaning, type MeaningVerdict } from '@/lib/claude-helper';
import type { PageWithSubject } from '@/lib/db';
import { DEFAULT_PASS, combinedPercent, needsMeaningCheck, reviewGrade, scoreRecall, type RecallResult } from '@/lib/recall';
import { playSound } from '@/lib/sound';
import type { Grade } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';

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
  const answer = page.text.trim();
  const question = page.qa ? page.question.trim() : '';
  // School: the answer must be word for word. University: a question is judged by meaning (understanding),
  // passages follow the subject's own mode.
  const mode = settings.profile === 'school' ? 'verbatim' : question ? 'meaning' : (page.subject_mode ?? 'verbatim');
  const pass = DEFAULT_PASS[mode];
  const dir = detectLanguage(answer) === 'ar' ? 'rtl' : 'ltr';

  const [typed, setTyped] = useState('');
  // Review first: the student reads the answer, then is tested on the question alone.
  const [reading, setReading] = useState(true);
  // Reading first is no longer a penalty: the grade is not capped.
  const looked = false;
  const [checking, setChecking] = useState(false);
  const [checked, setChecked] = useState<Checked | null>(null);

  const check = async (gaveUp = false) => {
    const result = scoreRecall(gaveUp ? '' : typed, answer, mode);
    let ai: MeaningVerdict | null = null;
    if (!gaveUp && needsMeaningCheck(mode, result.percent, pass) && aiAvailable() && signedIn) {
      setChecking(true);
      try {
        ai = await aiJudgeMeaning(answer, typed, false);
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
        <Card>
          {checked.grade !== 'good' ? (
            <>
              <Txt variant="caption" muted>
                {s.reviewOriginal}
              </Txt>
              <Txt variant="reading" dir={dir} style={{ textAlign: d.alignFor(dir) }}>
                {answer}
              </Txt>
            </>
          ) : null}
        </Card>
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
        onChangeText={setTyped}
        placeholder={s.reviewTypeHere}
        multiline
        dir={dir}
        style={{ minHeight: 110, textAlignVertical: 'top' }}
      />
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
