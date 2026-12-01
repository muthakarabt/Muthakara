import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useRewards } from '@/components/rewards';
import {
  Button,
  Card,
  Empty,
  Icon,
  IconBadge,
  Pill,
  ProgressBar,
  Row,
  Screen,
  Section,
  Txt,
  haptic,
  notify,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { HelperError, aiAvailable, aiExamPoints, type ExamPoint } from '@/lib/claude-helper';
import { addPages, getSubject, listPages, setPageImportant, type Page, type Subject } from '@/lib/db';
import { makeExamPlan, type ExamPlan } from '@/lib/exam-plan';
import { relativeDay } from '@/lib/i18n';
import { defaultRange } from '@/lib/pdf-range';
import { useReader } from '@/lib/reader';
import { detectLanguage } from '@/lib/text';
import { todayStr } from '@/lib/srs';

type Papers =
  | { step: 'idle' }
  | { step: 'reading'; progress: number }
  | { step: 'analyzing' }
  | { step: 'found'; points: ExamPoint[]; picked: boolean[] };

/**
 * The exam plan (`?subject=ID`): a day-by-day schedule until the exam, today's task,
 * and sample exam papers that the AI reads to pick out what the exam focuses on.
 * Those points are saved as important question cards, so the plan puts them first.
 */
export default function ExamScreen() {
  const { subject } = useLocalSearchParams<{ subject: string }>();
  const subjectId = Number(subject);
  const db = useSQLiteContext();
  const { s } = useApp();
  const { toast } = useRewards();
  const c = useTheme();
  const reader = useReader();
  const today = todayStr();

  const [sub, setSub] = useState<Subject | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [plan, setPlan] = useState<ExamPlan | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [papers, setPapers] = useState<Papers>({ step: 'idle' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const [sb, list] = await Promise.all([getSubject(db, subjectId), listPages(db, subjectId)]);
    setSub(sb);
    setPages(list);
    setPlan(sb ? makeExamPlan(list, todayStr(), sb.exam_date) : null);
    setLoaded(true);
  }, [db, subjectId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const points = pages.filter((p) => p.qa && p.label.startsWith(s.examPointLabel));
  const byId = new Map(pages.map((p) => [p.id, p]));

  /** Reads the papers' text, then asks the AI what the exam focuses on. */
  const analyze = async (readText: (onProgress: (p: number) => void) => Promise<string>) => {
    setPapers({ step: 'reading', progress: 0 });
    try {
      const text = (await readText((p) => setPapers({ step: 'reading', progress: p }))).trim();
      if (!text) {
        notify(s.examNoText);
        setPapers({ step: 'idle' });
        return;
      }
      setPapers({ step: 'analyzing' });
      const material = pages
        .filter((p) => !(p.qa && p.label.startsWith(s.examPointLabel)))
        .map((p) => ({ id: p.id, text: [p.question, p.text, p.keywords].filter((t) => t.trim()).join(' ') }))
        .filter((p) => p.text.trim());
      const found = await aiExamPoints(text, material);
      if (found.length === 0) {
        notify(s.examNoText);
        setPapers({ step: 'idle' });
        return;
      }
      haptic('success');
      setPapers({ step: 'found', points: found, picked: found.map(() => true) });
    } catch (e) {
      notify(e instanceof HelperError ? s.aiErrors[e.code] : s.examNoText);
      setPapers({ step: 'idle' });
    }
  };

  const fromPhotos = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: 10,
      quality: 0.85,
    });
    if (res.canceled || res.assets.length === 0) return;
    const uris = res.assets.map((a) => a.uri);
    analyze(async (onProgress) => {
      const texts: string[] = [];
      for (let i = 0; i < uris.length; i++) {
        texts.push(await reader.recognize(uris[i], (p) => onProgress((i + p) / uris.length)));
      }
      return texts.join('\n\n');
    });
  };

  const fromPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    const uri = res.assets[0].uri;
    analyze(async (onProgress) => {
      // An exam paper is short: the first 20 pages are plenty.
      const { pages: texts } = await reader.readPdf(uri, (p) => onProgress(p), defaultRange(20));
      return texts.join('\n\n');
    });
  };

  const savePoints = async () => {
    if (papers.step !== 'found') return;
    const chosen = papers.points.filter((_, i) => papers.picked[i]);
    if (chosen.length === 0) return;
    setSaving(true);
    try {
      await addPages(
        db,
        subjectId,
        chosen.map((p) => ({
          kind: 'text' as const,
          uri: '',
          label: s.examPointLabel,
          question: p.term,
          text: p.definition,
          qa: true,
          important: true,
        })),
      );
      // The parts that cover a point become important too, so the plan brings them first.
      const covered = new Set(chosen.flatMap((p) => p.parts).filter((id) => byId.has(id)));
      for (const id of covered) await setPageImportant(db, id, true);
      haptic('success');
      toast({ icon: 'star', title: s.examPointsAdded(chosen.length) });
      setPapers({ step: 'idle' });
      await load();
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return <Screen title={s.planTitle}>{null}</Screen>;
  if (!sub) {
    return (
      <Screen title={s.planTitle}>
        <Empty icon="alert-circle-outline" text={s.planNoPages} />
      </Screen>
    );
  }

  const todayDay = plan?.days[0];
  const todayIds = todayDay?.pageIds ?? [];
  const todayDone = plan ? plan.doneToday >= todayIds.length : false;
  const busy = papers.step === 'reading' || papers.step === 'analyzing';

  return (
    <Screen title={s.planTitle}>
      {reader.element}
      <Card tone="accent">
        <Row>
          <IconBadge icon="flash" tone="accent" size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt variant="heading">{sub.title}</Txt>
            <Txt variant="caption" muted>
              {plan ? s.examLeft(plan.daysLeft) : s.planNoExam}
            </Txt>
          </View>
        </Row>
      </Card>

      {!plan ? (
        <Card>
          <Txt>{pages.length === 0 ? s.planNoPages : s.planNoExam}</Txt>
          <Button small variant="secondary" icon="calendar-outline" title={sub.title} onPress={() => router.push(`/subject/${subjectId}`)} />
        </Card>
      ) : (
        <>
          <Card tone="primary">
            <Txt variant="heading">{s.planToday}</Txt>
            <Txt variant="caption" muted>
              {s.partsCount(todayIds.length)} · {s.planTodayCount(Math.min(plan.doneToday, todayIds.length), todayIds.length)}
            </Txt>
            <ProgressBar value={todayIds.length ? plan.doneToday / todayIds.length : 0} />
            {todayDone ? <Txt>{s.planTodayDone}</Txt> : null}
            <Button
              variant={todayDone ? 'secondary' : 'primary'}
              icon="play"
              title={plan.doneToday > 0 && !todayDone ? s.planContinue : s.planStart}
              onPress={() => router.push(`/review?subject=${subjectId}&exam=1&ids=${todayIds.join(',')}`)}
            />
          </Card>

          <Section title={s.planDaysTitle}>
            <View style={{ gap: Spacing.two }}>
              {plan.days.map((day) => (
                <Card key={day.date} style={{ padding: Spacing.three }}>
                  <Row>
                    <Icon
                      name={day.finalPass ? 'star' : day.index === 0 ? (todayDone ? 'checkmark-circle' : 'today-outline') : 'calendar-outline'}
                      color={day.finalPass ? c.accent : c.primary}
                    />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt bold>{relativeDay(day.date, today, s)}</Txt>
                      <Txt variant="caption" muted numberOfLines={2}>
                        {day.finalPass ? `${s.planFinalPass} · ` : ''}
                        {day.pageIds
                          .map((id) => byId.get(id))
                          .filter((p): p is Page => !!p)
                          .map((p) => (p.qa ? p.question : p.label))
                          .join('، ')}
                      </Txt>
                    </View>
                    <Pill text={s.partsCount(day.pageIds.length)} tone={day.finalPass ? 'accent' : 'primary'} />
                  </Row>
                </Card>
              ))}
            </View>
          </Section>
        </>
      )}

      <Section title={s.examPapersTitle}>
        <Card>
          <Txt variant="caption" muted>
            {s.examPapersHint}
          </Txt>
          {busy ? (
            <View style={{ gap: Spacing.two }}>
              <Row>
                <ActivityIndicator color={c.primary} />
                <Txt style={{ flex: 1 }}>{papers.step === 'reading' ? s.examReading : s.examAnalyzing}</Txt>
              </Row>
              {papers.step === 'reading' ? <ProgressBar value={papers.progress} height={6} /> : null}
            </View>
          ) : (
            <Row gap={Spacing.two}>
              <Button style={{ flex: 1 }} variant="secondary" icon="images-outline" title={s.examPapersPhotos} onPress={fromPhotos} disabled={!aiAvailable()} />
              <Button style={{ flex: 1 }} variant="secondary" icon="document-text-outline" title={s.examPapersPdf} onPress={fromPdf} disabled={!aiAvailable()} />
            </Row>
          )}
        </Card>
      </Section>

      {papers.step === 'found' ? (
        <Animated.View entering={FadeInDown} style={{ gap: Spacing.two }}>
          <Txt variant="heading">{s.examPointsFound(papers.points.length)}</Txt>
          {papers.points.map((p, i) => {
            const on = papers.picked[i];
            const dir = detectLanguage(p.term + ' ' + p.definition) === 'ar' ? 'rtl' : 'ltr';
            return (
              <Pressable
                key={i}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: on }}
                onPress={() =>
                  setPapers((cur) =>
                    cur.step === 'found' ? { ...cur, picked: cur.picked.map((v, j) => (j === i ? !v : v)) } : cur,
                  )
                }>
                <Card style={{ padding: Spacing.three, opacity: on ? 1 : 0.55 }}>
                  <Row align="flex-start">
                    <Icon name={on ? 'checkbox' : 'square-outline'} color={c.primary} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt bold dir={dir}>
                        {p.term}
                      </Txt>
                      <Txt dir={dir}>{p.definition}</Txt>
                    </View>
                  </Row>
                </Card>
              </Pressable>
            );
          })}
          <Button
            icon="star"
            title={s.examPointsAdd(papers.picked.filter(Boolean).length)}
            onPress={savePoints}
            loading={saving}
            disabled={!papers.picked.some(Boolean)}
          />
        </Animated.View>
      ) : null}

      {points.length > 0 ? (
        <Section title={s.examPointsTitle}>
          <View style={{ gap: Spacing.two }}>
            {points.map((p) => {
              const dir = detectLanguage(p.question + ' ' + p.text) === 'ar' ? 'rtl' : 'ltr';
              return (
                <Card key={p.id} style={{ padding: Spacing.three }}>
                  <Txt bold dir={dir}>
                    {p.question}
                  </Txt>
                  <Txt dir={dir}>{p.text}</Txt>
                </Card>
              );
            })}
          </View>
        </Section>
      ) : null}
    </Screen>
  );
}
