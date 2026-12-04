import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';

import { PointsText } from '@/components/points-text';
import { useRewards } from '@/components/rewards';
import { Button, Card, Pill, ProgressBar, Row, Txt } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { HelperError, aiKeyPoints, type HelperErrorCode } from '@/lib/claude-helper';
import { addPages, type NewPage } from '@/lib/db';
import { toImageData } from '@/lib/image-data';
import { clearPendingImages } from '@/lib/import-queue';
import { mergeSections, pointsContext, POINTS_PAGES, sectionText, type KeySection } from '@/lib/key-points';
import { openCheckout } from '@/lib/subscribe';
import { detectLanguage } from '@/lib/text';

/**
 * Page photos to "important points": the AI looks at the photos a few at a time and keeps, for
 * each heading, its evidence and points. Each heading is saved as a card that asks the heading.
 * `onFull` switches back to reading the whole text.
 */
export function KeyPointsImport({ subjectId, uris, onFull }: { subjectId: number; uris: string[]; onFull: () => void }) {
  const db = useSQLiteContext();
  const { s } = useApp();
  const { toast } = useRewards();
  const c = useTheme();
  const [done, setDone] = useState(0);
  const [sections, setSections] = useState<KeySection[] | null>(null);
  const [error, setError] = useState<HelperErrorCode | null>(null);
  const [saving, setSaving] = useState(false);
  const labels = s.keyLabels;

  useEffect(() => {
    let alive = true;
    (async () => {
      let all: KeySection[] = [];
      for (let i = 0; i < uris.length; i += POINTS_PAGES) {
        const batch = uris.slice(i, i + POINTS_PAGES);
        const images = await Promise.all(batch.map(async (u) => (await toImageData(u)).base64));
        const next = await aiKeyPoints(images, pointsContext(all, labels));
        if (!alive) return;
        all = mergeSections(all, next);
        setDone(Math.min(uris.length, i + batch.length));
      }
      if (alive) setSections(all);
    })().catch((e) => {
      if (alive) setError(e instanceof HelperError ? e.code : 'failed');
    });
    return () => {
      alive = false;
    };
    // Runs once for the photos the screen was opened with.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uris]);

  const save = async () => {
    if (!sections?.length) return;
    setSaving(true);
    try {
      const pages: NewPage[] = sections.map((x) => ({
        kind: 'text',
        uri: '',
        label: x.title,
        question: x.title,
        text: sectionText(x, labels),
        qa: true,
      }));
      await addPages(db, subjectId, pages);
      clearPendingImages();
      toast({ icon: 'checkmark-circle', title: s.pointsFound(pages.length) });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <View style={{ gap: Spacing.three }}>
        <Card tone="warning" style={{ gap: Spacing.two }}>
          <Txt variant="caption">{s.aiErrors[error]}</Txt>
          {error === 'sign_in' ? (
            <Button variant="ghost" icon="person-circle-outline" title={s.aiSignIn} onPress={() => router.push('/account')} />
          ) : error === 'free_used' ? (
            <Button variant="ghost" icon="star-outline" title={s.aiSubscribe} onPress={() => void openCheckout()} />
          ) : null}
        </Card>
        <Button variant="secondary" icon="document-text-outline" title={s.pointsUseFull} onPress={onFull} />
      </View>
    );
  }

  if (!sections) {
    return (
      <Card>
        <Row>
          <ActivityIndicator color={c.primary} />
          <Txt style={{ flex: 1 }}>{s.pointsReading(Math.min(done + 1, uris.length), uris.length)}</Txt>
        </Row>
        <ProgressBar value={uris.length ? done / uris.length : 0} height={6} />
      </Card>
    );
  }

  return (
    <View style={{ gap: Spacing.three }}>
      {sections.length ? (
        <>
          <Pill icon="sparkles-outline" text={s.pointsFound(sections.length)} />
          <Txt variant="caption" muted>
            {s.pointsHint}
          </Txt>
          {sections.map((x, i) => {
            const dir = detectLanguage(x.title) === 'en' ? 'ltr' : 'rtl';
            return (
              <Card key={i} style={{ gap: Spacing.two }}>
                <Txt variant="heading" bold dir={dir}>
                  {x.title}
                </Txt>
                <PointsText dir={dir} text={sectionText(x, labels)} />
              </Card>
            );
          })}
          <Button title={s.pointsSave} icon="checkmark" onPress={save} loading={saving} />
        </>
      ) : (
        <Card tone="warning">
          <Txt variant="caption">{s.pointsNone}</Txt>
        </Card>
      )}
      <Button variant="ghost" icon="document-text-outline" title={s.pointsUseFull} onPress={onFull} disabled={saving} />
    </View>
  );
}
