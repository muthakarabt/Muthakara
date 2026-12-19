import { Redirect } from 'expo-router';
import { View } from 'react-native';

import { Card, Row, Screen, Section, Txt } from '@/components/ui';
import { Colors, Radius, Spacing } from '@/constants/theme';
import { useApp } from '@/lib/app-context';
import { designPageEnabled } from '@/lib/design-page';
import { useTheme } from '@/hooks/use-theme';

const VARIANTS = ['hero', 'title', 'heading', 'body', 'caption', 'reading'] as const;

/** Shows the colours and type scale straight from the code, so the page never drifts from the app. */
export default function DesignPage() {
  const { s } = useApp();
  const c = useTheme();
  if (!designPageEnabled()) return <Redirect href="/" />;

  return (
    <Screen title={s.designTitle}>
      <Section title={s.designColors}>
        <Row wrap gap={Spacing.three} align="flex-start">
          {Object.entries(c).map(([name, value]) => (
            <Card key={name} style={{ width: 150, padding: Spacing.three, gap: Spacing.two }}>
              <View style={{ height: 44, borderRadius: Radius.small, backgroundColor: value, borderWidth: 1, borderColor: c.border }} />
              <Txt variant="caption" dir="ltr" bold>
                {name}
              </Txt>
              <Txt variant="caption" dir="ltr" muted>
                {value} · {Colors.dark[name as keyof typeof Colors.dark]}
              </Txt>
            </Card>
          ))}
        </Row>
      </Section>
      <Section title={s.designType}>
        <Card>
          {VARIANTS.map((v) => (
            <Txt key={v} variant={v}>
              {s.appName} · {v}
            </Txt>
          ))}
        </Card>
      </Section>
    </Screen>
  );
}
