import { View } from 'react-native';

import { Card, Icon, Row, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';

/**
 * For a passage longer than about three lines: it is memorised by repetition, not by
 * ordering. Write it, say it aloud several times, listen to it, then try it from memory.
 */
export function RepeatSteps({ title }: { title?: string } = {}) {
  const { s } = useApp();
  const c = useTheme();
  return (
    <Card tone="accent" style={{ gap: Spacing.two }}>
      <Row>
        <Icon name="repeat-outline" color={c.accent} />
        <Txt bold style={{ flex: 1 }}>
          {title ?? s.repeatTitle}
        </Txt>
      </Row>
      <View style={{ gap: Spacing.one }}>
        {s.repeatSteps.map((step, i) => (
          <Txt key={i} variant="caption">
            {`${i + 1}. ${step}`}
          </Txt>
        ))}
      </View>
    </Card>
  );
}
