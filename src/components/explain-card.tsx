import { PointsText } from '@/components/points-text';
import { Card, Icon, Row, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { detectLanguage } from '@/lib/text';

/** The commentator's explanation under a part of the author's text: to read and understand, not to memorise. */
export function ExplainCard({ text }: { text: string }) {
  const { s } = useApp();
  const c = useTheme();
  if (!text.trim()) return null;
  return (
    <Card>
      <Row>
        <Icon name="book-outline" color={c.primary} />
        <Txt bold style={{ flex: 1 }}>
          {s.explainLabel}
        </Txt>
      </Row>
      <Txt variant="caption" muted>
        {s.explainHint}
      </Txt>
      <PointsText text={text} dir={detectLanguage(text) === 'en' ? 'ltr' : 'rtl'} />
    </Card>
  );
}
