import { router } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Button, Card, IconBadge, Row, Screen, Txt, type IconName } from '@/components/ui';
import { useApp } from '@/lib/app-context';
import { isBrandNew } from '@/lib/first-lesson';

/**
 * The instructions screen: the first thing a new student sees (behind EXPO_PUBLIC_FIRST_LESSON).
 * Top card: add the first lesson (camera, photos or PDF). Below it: how to study, memorise, review, practise.
 * The card stays here for good; it is not on the home page and not inside a subject.
 */
export default function Guide() {
  const db = useSQLiteContext();
  const { s, settings, updateSettings } = useApp();
  const [parts, setParts] = useState<number | null>(null);

  useEffect(() => {
    if (!settings.guideSeen) updateSettings({ guideSeen: true });
    // Mark it seen once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM pages').then((r) => setParts(r?.n ?? 0));
  }, [db]);

  const steps: { icon: IconName; title: string; body: string }[] = [
    { icon: 'book-outline', title: s.guideHowStudyTitle, body: s.guideHowStudy },
    { icon: 'bulb-outline', title: s.guideHowMemoTitle, body: s.guideHowMemo },
    { icon: 'repeat', title: s.guideHowReviewTitle, body: s.guideHowReview },
    { icon: 'checkmark-done-circle-outline', title: s.guideHowTestTitle, body: s.guideHowTest },
  ];

  return (
    <Screen title={s.guideTitle} footer={<Button title={s.guideStart} onPress={() => router.replace('/')} />}>
      <Card tone="primary">
        <Row>
          <IconBadge icon="add-circle-outline" tone="primary" size={42} />
          <View style={{ flex: 1 }}>
            <Txt variant="heading">{parts !== null && !isBrandNew(parts) ? s.firstLessonMore : s.firstLessonTitle}</Txt>
            {parts !== null && isBrandNew(parts) ? (
              <Txt variant="caption" muted>
                {s.firstLessonPrepare}
              </Txt>
            ) : null}
          </View>
        </Row>
        <Row>
          <Button small variant="secondary" icon="camera-outline" title={s.camera} onPress={() => router.push('/subject/new?start=camera')} />
          <Button small variant="secondary" icon="images-outline" title={s.gallery} onPress={() => router.push('/subject/new?start=gallery')} />
          <Button small variant="secondary" icon="document-text-outline" title={s.pdf} onPress={() => router.push('/subject/new?start=pdf')} />
        </Row>
      </Card>
      {steps.map((st) => (
        <Card key={st.title}>
          <Row>
            <IconBadge icon={st.icon} tone="primary" size={40} />
            <View style={{ flex: 1 }}>
              <Txt variant="heading">{st.title}</Txt>
              <Txt variant="caption" muted>
                {st.body}
              </Txt>
            </View>
          </Row>
        </Card>
      ))}
    </Screen>
  );
}
