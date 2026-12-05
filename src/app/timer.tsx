import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Row, Screen, Txt, haptic } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';

/** Choose how the test runs: a timer per question (set in minutes), or none. */
export default function TimerChoice() {
  const { subject } = useLocalSearchParams<{ subject?: string }>();
  const { s, settings } = useApp();
  const [minutes, setMinutes] = useState(Math.max(1, Math.round(settings.answerSeconds / 60)));

  const go = (seconds: number) => router.push(`/review?subject=${subject}&timer=${seconds}`);

  return (
    <Screen title={s.reviewSession}>
      <Row gap={Spacing.three} style={{ alignItems: 'stretch' }}>
        <Card style={{ flex: 1, gap: Spacing.three }}>
          <Txt variant="heading" center>
            {s.timerAsk}
          </Txt>
          <Txt variant="caption" muted center>
            {s.timerPerQuestion(minutes)}
          </Txt>
          <Row gap={Spacing.three} style={{ justifyContent: 'center' }}>
            <Button
              variant="secondary"
              title="−"
              onPress={() => {
                haptic();
                setMinutes((m) => Math.max(1, m - 1));
              }}
            />
            <Button
              variant="secondary"
              title="+"
              onPress={() => {
                haptic();
                setMinutes((m) => m + 1);
              }}
            />
          </Row>
          <Button variant="accent" title={s.timerChoose} onPress={() => go(minutes * 60)} />
        </Card>
        <Card style={{ flex: 1, gap: Spacing.three }}>
          <Txt variant="heading" center>
            {s.timerNone}
          </Txt>
          <Button variant="secondary" title={s.timerChoose} onPress={() => go(0)} />
        </Card>
      </Row>
    </Screen>
  );
}
