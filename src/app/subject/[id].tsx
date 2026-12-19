import * as DocumentPicker from 'expo-document-picker';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';

import { DatePicker } from '@/components/date-picker';
import { RecallModePicker } from '@/components/recall-mode-picker';
import {
  Button,
  Card,
  Empty,
  GradientCard,
  Icon,
  IconBadge,
  IconButton,
  Input,
  Pill,
  Row,
  Screen,
  Section,
  Txt,
  confirmAction,
  notify,
  type IconName,
} from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useMediaUri } from '@/hooks/use-media-uri';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import {
  deletePages,
  deleteSubject,
  getPagesSnapshot,
  restorePages,
  getSubjectSnapshot,
  restoreSubjectSnapshot,
  getSubject,
  listPages,
  renameSubject,
  setSubjectExam,
  type Page,
  type Subject,
  getRecallPrefs,
  setRecallPrefs,
  type RecallPrefs,
} from '@/lib/db';
import { getWriteStrings } from '@/lib/write-strings';
import { relativeDay } from '@/lib/i18n';
import { setPendingFile, setPendingImages } from '@/lib/import-queue';
import { deleteFiles } from '@/lib/media';
import { useRewards } from '@/components/rewards';
import { daysToExam, examGap, todayStr } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';

export default function SubjectScreen() {
  const { id, start } = useLocalSearchParams<{ id: string; start?: string }>();
  const subjectId = Number(id);
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const { toast } = useRewards();
  const c = useTheme();
  const [subject, setSubject] = useState<Subject | null>(null);
  const [pages, setPages] = useState<Page[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [recall, setRecall] = useState<RecallPrefs | null>(null);
  // Choosing parts to delete: off until the student asks for it.
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<number[]>([]);
  const w = getWriteStrings(settings.language, settings.gender);

  const load = useCallback(async () => {
    const [sub, list, prefs] = await Promise.all([getSubject(db, subjectId), listPages(db, subjectId), getRecallPrefs(db, subjectId)]);
    setRecall(prefs);
    setSubject(sub);
    setPages(list);
  }, [db, subjectId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const importImages = (uris: string[]) => {
    if (!uris.length) return;
    setPendingImages(subjectId, uris);
    router.push(`/import?subject=${subjectId}`);
  };

  const fromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) {
      notify(s.cameraDenied);
      return;
    }
    const res = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.85,
      // On phones, let the user crop to just the text: it makes reading the photo more accurate.
      allowsEditing: Platform.OS !== 'web',
    });
    if (!res.canceled) importImages(res.assets.map((a) => a.uri));
  };

  const fromGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      orderedSelection: true,
      selectionLimit: 30,
      quality: 0.85,
    });
    if (!res.canceled) importImages(res.assets.map((a) => a.uri));
  };

  const fromPdf = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    setPendingFile(subjectId, { uri: res.assets[0].uri, name: res.assets[0].name });
    router.push(`/file?subject=${subjectId}`);
  };

  // Coming from the home card "add your first lesson": open the chosen way to add content, once.
  // The camera first gets a short explanation of why it is needed, before the system asks.
  const started = useRef(false);
  useEffect(() => {
    if (!start || started.current) return;
    started.current = true;
    (async () => {
      if (start === 'camera') {
        const ok = await confirmAction({ title: s.cameraWhyTitle, message: s.cameraWhyBody, ok: s.cameraWhyOk, cancel: s.cancel });
        if (ok) await fromCamera();
      } else if (start === 'gallery') await fromGallery();
      else if (start === 'pdf') await fromPdf();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start]);

  const remove = async () => {
    const ok = await confirmAction({
      title: s.deleteSubject,
      message: s.deleteSubjectConfirm,
      ok: s.delete,
      cancel: s.cancel,
    });
    if (!ok) return;
    // Keep the rows and the files for a few seconds, so the student can undo.
    const snap = await getSubjectSnapshot(db, subjectId);
    const uris = await deleteSubject(db, subjectId);
    const timer = setTimeout(() => deleteFiles(uris), 5500);
    toast({
      icon: 'trash-outline',
      title: s.subjectDeleted,
      action: {
        label: s.undo,
        onPress: () => {
          clearTimeout(timer);
          if (!snap) return;
          void restoreSubjectSnapshot(db, snap).then(() => toast({ icon: 'checkmark-circle-outline', title: s.subjectRestored }));
        },
      },
    });
    router.back();
  };

  /** Deletes the given parts after a yes, with a few seconds to undo (like deleting a subject). */
  const removeParts = async (ids: number[], message: string) => {
    if (!ids.length) return;
    const ok = await confirmAction({ title: s.delete, message, ok: s.delete, cancel: s.cancel });
    if (!ok) return;
    const rows = await getPagesSnapshot(db, ids);
    const uris = await deletePages(db, ids);
    const timer = setTimeout(() => deleteFiles(uris), 5500);
    setSelecting(false);
    setPicked([]);
    await load();
    toast({
      icon: 'trash-outline',
      title: s.partsDeleted,
      action: {
        label: s.undo,
        onPress: () => {
          clearTimeout(timer);
          void restorePages(db, rows).then(async () => {
            await load();
            toast({ icon: 'checkmark-circle-outline', title: s.partsRestored });
          });
        },
      },
    });
  };

  const saveName = async () => {
    if (renaming?.trim()) await renameSubject(db, subjectId, renaming.trim());
    setRenaming(null);
    await load();
  };

  const today = todayStr();
  const fresh = pages.filter((p) => !p.studied_on).length;
  const due = pages.filter((p) => p.due && p.due <= today).length;
  const playable = pages.some((p) => p.text.trim() || p.keywords.trim());

  const addButtons: { icon: IconName; title: string; onPress: () => void }[] = [
    { icon: 'help-circle-outline', title: s.questionCard, onPress: () => router.push(`/question?subject=${subjectId}`) },
    { icon: 'camera-outline', title: s.camera, onPress: fromCamera },
    { icon: 'images-outline', title: s.gallery, onPress: fromGallery },
    { icon: 'document-text-outline', title: s.pdf, onPress: fromPdf },
    { icon: 'clipboard-outline', title: s.pasteText, onPress: () => router.push(`/import?subject=${subjectId}&mode=text`) },
  ];

  return (
    <Screen
      title={subject?.title ?? ''}
      right={<IconButton icon="create-outline" label={s.rename} onPress={() => setRenaming(subject?.title ?? '')} />}>
      {renaming !== null ? (
        <Card>
          <Input label={s.subjectTitle} value={renaming} onChangeText={setRenaming} autoFocus onSubmitEditing={saveName} />
          <Row gap={Spacing.two}>
            <Button style={{ flex: 1 }} title={s.save} onPress={saveName} />
            <Button style={{ flex: 1 }} variant="ghost" title={s.cancel} onPress={() => setRenaming(null)} />
          </Row>
        </Card>
      ) : null}

      <GradientCard>
        <Txt color="#FFFFFFDD" variant="caption">
          {s.subjectStats(pages.length, fresh, due)}
        </Txt>
        <Row gap={Spacing.two}>
          <Button
            // White only when there is something to study, so an empty subject's button looks switched off.
            style={[{ flex: 1 }, fresh > 0 && { backgroundColor: '#FFFFFF' }]}
            variant="secondary"
            icon="book-outline"
            title={s.study}
            disabled={fresh === 0}
            onPress={() => router.push(`/study?subject=${subjectId}`)}
          />
          <Button
            // Same look as "ذاكر": white when there is something to review, so it reads on the green card.
            style={[{ flex: 1 }, due > 0 && { backgroundColor: '#FFFFFF' }]}
            variant="secondary"
            icon="repeat"
            title={s.review}
            disabled={due === 0}
            onPress={() => router.push(`/timer?subject=${subjectId}`)}
          />
        </Row>
        {fresh === 0 ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(`/import?subject=${subjectId}`)}
            style={{ alignSelf: 'center', paddingVertical: 4 }}>
            <Txt variant="caption" color="#FFFFFFDD" style={{ textDecorationLine: 'underline' }}>
              {s.addContentFirst}
            </Txt>
          </Pressable>
        ) : null}
        <Button
          variant="light"
          icon="create-outline"
          title={w.session}
          disabled={!pages.some((p) => p.text.trim())}
          onPress={() => router.push(`/write?subject=${subjectId}`)}
        />
        <Button
          variant="light"
          icon="school-outline"
          title={s.gamesTitle}
          disabled={!playable}
          onPress={() => router.push(`/games?subject=${subjectId}`)}
        />
      </GradientCard>

      <ExamCard
        examDate={subject?.exam_date ?? ''}
        hasPages={pages.length > 0}
        onChange={async (date) => {
          await setSubjectExam(db, subjectId, date);
          setSubject((sub) => (sub ? { ...sub, exam_date: date } : sub));
        }}
        onCram={() => router.push(`/exam?subject=${subjectId}`)}
      />

      <Section title={s.addContent}>
        <Row wrap gap={Spacing.two} align="stretch">
          {addButtons.map((b) => (
            <Card
              key={b.icon}
              onPress={b.onPress}
              style={{ width: '48%', flexGrow: 1, alignItems: 'center', paddingVertical: Spacing.three, gap: Spacing.two }}>
              <IconBadge icon={b.icon} tone="primary" size={42} />
              <Txt variant="caption" bold center>
                {b.title}
              </Txt>
            </Card>
          ))}
        </Row>
      </Section>

      {pages.some((p) => !p.qa && p.text.trim()) ? (
        <Button
          variant="secondary"
          icon="sparkles-outline"
          title={s.aiButton}
          onPress={() => router.push(`/ai-questions?subject=${subjectId}`)}
        />
      ) : null}

      {recall ? (
        <Section title={w.modeTitle}>
          <RecallModePicker
            mode={recall.mode}
            pass={recall.pass}
            onChange={(next) => {
              setRecall(next);
              setRecallPrefs(db, subjectId, next);
            }}
          />
        </Section>
      ) : null}

      <Section
        title={s.partsCount(pages.length)}
        action={
          pages.length > 0 ? (
            <Button
              small
              variant={selecting ? 'ghost' : 'secondary'}
              icon={selecting ? 'close' : 'checkbox-outline'}
              title={selecting ? s.cancel : s.selectToDelete}
              onPress={() => {
                setSelecting(!selecting);
                setPicked([]);
              }}
            />
          ) : undefined
        }>
        {pages.length === 0 ? <Empty icon="leaf-outline" text={s.noPages} /> : null}
        <View style={{ gap: Spacing.two }}>
          {pages.map((p) => {
            const isDue = !!p.due && p.due <= today;
            const snippet = (p.qa ? p.question : p.text).trim();
            const isPicked = picked.includes(p.id);
            return (
              <Card
                key={p.id}
                onPress={() =>
                  selecting
                    ? setPicked((list) => (isPicked ? list.filter((x) => x !== p.id) : [...list, p.id]))
                    : router.push(`/page/${p.id}`)
                }
                style={[{ padding: Spacing.three }, isPicked && { borderWidth: 2, borderColor: c.danger }]}>
                <Row>
                  {selecting ? (
                    <Icon name={isPicked ? 'checkbox' : 'square-outline'} color={isPicked ? c.danger : c.textSecondary} />
                  ) : null}
                  {p.kind === 'image' && p.uri ? (
                    <Thumb uri={p.uri} />
                  ) : (
                    <IconBadge
                      icon={p.qa ? 'help-circle-outline' : p.kind === 'pdf' ? 'document-text-outline' : p.kind === 'read' ? 'book-outline' : 'reader-outline'}
                      tone={p.qa ? 'accent' : 'sky'}
                      size={52}
                    />
                  )}
                  <View style={{ flex: 1, gap: 2 }}>
                    <Row style={{ justifyContent: 'space-between' }}>
                      <Row gap={4} style={{ flex: 1 }}>
                        {p.important ? <Icon name="star" size={14} color={c.accent} /> : null}
                        <Txt variant="caption" bold numberOfLines={1} style={{ flex: 1 }}>
                          {p.label}
                        </Txt>
                      </Row>
                      {!p.studied_on ? (
                        <Pill tone="muted" text={s.statusNew} />
                      ) : (
                        <Pill tone={isDue ? 'accent' : 'primary'} text={relativeDay(p.due ?? today, today, s)} />
                      )}
                    </Row>
                    {snippet ? (
                      <Txt
                        variant="caption"
                        muted
                        numberOfLines={2}
                        dir={detectLanguage(snippet) === 'ar' ? 'rtl' : 'ltr'}>
                        {snippet}
                      </Txt>
                    ) : null}
                  </View>
                </Row>
              </Card>
            );
          })}
        </View>
      </Section>

      {selecting ? (
        <Button
          variant="danger"
          icon="trash-outline"
          title={s.deleteSelected}
          disabled={picked.length === 0}
          onPress={() => removeParts(picked, s.deleteSelectedConfirm(picked.length))}
        />
      ) : null}

      {pages.length > 0 ? (
        <Button
          variant="danger"
          icon="trash-bin-outline"
          title={s.deleteAll}
          onPress={() => removeParts(pages.map((p) => p.id), s.deleteAllConfirm)}
        />
      ) : null}

      <Button variant="ghost" icon="trash-outline" title={s.deleteSubject} onPress={remove} />

    </Screen>
  );
}

/** A page photo's small preview (on the web the photo is read from where it is kept). */
function Thumb({ uri }: { uri: string }) {
  const c = useTheme();
  const shown = useMediaUri(uri);
  return (
    <Image
      source={shown ? { uri: shown } : undefined}
      style={{ width: 52, height: 52, borderRadius: Radius.small, backgroundColor: c.border }}
      contentFit="cover"
    />
  );
}

/** The subject's exam day: once set, reviews come back before it and an exam cram is offered. */
function ExamCard({
  examDate,
  hasPages,
  onChange,
  onCram,
}: {
  examDate: string;
  hasPages: boolean;
  onChange: (date: string) => void;
  onCram: () => void;
}) {
  const { s } = useApp();
  const c = useTheme();
  const today = todayStr();
  const left = daysToExam(examDate, today);
  const [picking, setPicking] = useState(false);
  const pick = (date: string) => {
    setPicking(false);
    onChange(date);
  };

  if (left === null) {
    return (
      <Card>
        <Row align="flex-start">
          <IconBadge icon="calendar-outline" tone="accent" size={40} />
          <View style={{ flex: 1, gap: 2 }}>
            <Txt bold>{s.examTitle}</Txt>
            <Txt variant="caption" muted>
              {s.examNone}
            </Txt>
          </View>
        </Row>
        {picking ? (
          <DatePicker value="" onChange={pick} />
        ) : (
          <Button small variant="secondary" icon="calendar" title={s.examSet} onPress={() => setPicking(true)} />
        )}
      </Card>
    );
  }

  return (
    <Card tone="accent">
      <Row>
        <Icon name="calendar" color={c.accent} />
        <Txt variant="heading" style={{ flex: 1 }}>
          {s.examLeft(left)}
        </Txt>
      </Row>
      {picking ? (
        <DatePicker value={examDate} onChange={pick} />
      ) : (
        <Button small variant="secondary" icon="calendar-outline" title={s.examChange} onPress={() => setPicking(true)} />
      )}
      {examGap(left) !== null ? (
        <View style={{ gap: 2 }}>
          <Txt bold>{s.examRhythm(examGap(left) ?? 0)}</Txt>
          <Txt variant="caption" muted>
            {s.examRhythmHint}
          </Txt>
        </View>
      ) : null}
      <Button variant="accent" icon="flash" title={s.examCram} disabled={!hasPages} onPress={onCram} />
      <Txt variant="caption" muted>
        {s.examCramHint}
      </Txt>
      <Button small variant="ghost" icon="close" title={s.examClear} onPress={() => onChange('')} />
    </Card>
  );
}
