import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Card, Row, Screen, Txt, haptic } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';

/** Choose how the test runs: a timer per question (in seconds, the same unit as Settings), or none. */
export default function TimerChoice() {
  const { subject } = useLocalSearchParams<{ subject?: string }>();
  const { s, settings } = useApp();
  // Starts from the Settings value, so the test uses the time the student already chose.
  const [seconds, setSeconds] = useState(settings.answerSeconds);

  const go = (chosen: number) => router.push(`/review?subject=${subject}&timer=${chosen}`);

  return (
    <Screen title={s.reviewSession}>
      <Row gap={Spacing.three} style={{ alignItems: 'stretch' }}>
        <Card style={{ flex: 1, gap: Spacing.three }}>
          <Txt variant="heading" center>
            {s.timerAsk}
          </Txt>
          <Txt variant="caption" muted center>
            {s.seconds(seconds)}
          </Txt>
          <Row gap={Spacing.three} style={{ justifyContent: 'center' }}>
            <Button
              variant="secondary"
              title="−"
              onPress={() => {
                haptic();
                setSeconds((n) => Math.max(15, n - 15));
              }}
            />
            <Button
              variant="secondary"
              title="+"
              onPress={() => {
                haptic();
                setSeconds((n) => Math.min(300, n + 15));
              }}
            />
          </Row>
          <Button variant="accent" title={s.timerChoose} onPress={() => go(seconds)} />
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
