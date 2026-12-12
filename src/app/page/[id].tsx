import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';

import { PageView } from '@/components/page-view';
import { ExplainCard } from '@/components/explain-card';
import { Button, Card, Icon, Input, Pill, Row, Screen, Section, Txt, confirmAction, haptic, notify } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { HelperError, aiAvailable, aiFixReading, aiNotes } from '@/lib/claude-helper';
import { useApp } from '@/lib/app-context';
import { splitPoints } from '@/lib/points';
import { deletePage, getPage, getPageRow, resetPage, restorePageRow, setPageImportant, updatePageNotes, type PageWithSubject } from '@/lib/db';
import { useRewards } from '@/components/rewards';
import { relativeDay } from '@/lib/i18n';
import { deleteFiles } from '@/lib/media';
import { findVoice, readAloud } from '@/lib/speech';
import { ListenSpeed } from '@/components/listen-speed';
import { todayStr } from '@/lib/srs';
import { detectLanguage } from '@/lib/text';
import { getWriteStrings } from '@/lib/write-strings';

export default function PageScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const pageId = Number(id);
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const { toast } = useRewards();
  const c = useTheme();
  const [page, setPage] = useState<PageWithSubject | null>(null);
  const [text, setText] = useState('');
  const [keywords, setKeywords] = useState('');
  const [question, setQuestion] = useState('');
  const [saved, setSaved] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [fixing, setFixing] = useState(false);
  /** The text and question before the AI fix, so the student can go back before saving. */
  const [beforeFix, setBeforeFix] = useState<null | { text: string; question: string }>(null);
  const [speaking, setSpeaking] = useState<null | (() => void)>(null);

  const load = useCallback(async () => {
    const p = await getPage(db, pageId);
    setPage(p);
    setText(p?.text ?? '');
    setKeywords(p?.keywords ?? '');
    setQuestion(p?.question ?? '');
    setBeforeFix(null);
  }, [db, pageId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Stop reading when leaving the screen.
  useEffect(() => () => speaking?.(), [speaking]);

  const save = async () => {
    await updatePageNotes(db, pageId, { text: text.trim(), keywords: keywords.trim(), question: question.trim() });
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
    await load();
  };

  /** Claude fills in key words and a question from the passage; the user still taps save. */
  const suggest = async () => {
    setSuggesting(true);
    try {
      const notes = await aiNotes(text.trim());
      setKeywords(notes.keywords);
      setQuestion(notes.question);
    } catch (e) {
      notify(s.aiErrors[e instanceof HelperError ? e.code : 'failed']);
    } finally {
      setSuggesting(false);
    }
  };

  /** The AI fixes reading mistakes in the text (and the question); nothing is saved until the student taps save. */
  const fixReading = async () => {
    setFixing(true);
    try {
      const withQuestion = page?.qa === 1 && question.trim() ? question.trim() : '';
      const fixed = await aiFixReading(text.trim(), withQuestion);
      setBeforeFix({ text, question });
      setText(fixed.text);
      if (withQuestion) setQuestion(fixed.question);
    } catch (e) {
      notify(s.aiErrors[e instanceof HelperError ? e.code : 'failed']);
    } finally {
      setFixing(false);
    }
  };

  const undoFix = () => {
    if (!beforeFix) return;
    setText(beforeFix.text);
    setQuestion(beforeFix.question);
    setBeforeFix(null);
  };

  const listen = async () => {
    if (speaking) {
      speaking();
      setSpeaking(null);
      return;
    }
    const lang = detectLanguage(text);
    const voice = await findVoice(lang);
    if (!voice) {
      notify(s.noVoice(lang, Platform.OS));
      return;
    }
    const stop = readAloud(text.trim(), { repeats: 1, speed: settings.listenSpeed, voice, onDone: () => setSpeaking(null) });
    setSpeaking(() => stop);
  };

  const reset = async () => {
    const ok = await confirmAction({ title: s.resetProgress, message: '', ok: s.resetProgress, cancel: s.cancel });
    if (!ok) return;
    await resetPage(db, pageId);
    await load();
  };

  const remove = async () => {
    const ok = await confirmAction({ title: s.deletePage, message: s.deletePageConfirm, ok: s.delete, cancel: s.cancel });
    if (!ok) return;
    // Keep a copy of the row and the file for a few seconds, so the student can undo.
    const row = await getPageRow(db, pageId);
    const uri = await deletePage(db, pageId);
    const timer = setTimeout(() => deleteFiles([uri]), 5500);
    toast({
      icon: 'trash-outline',
      title: s.pageDeleted,
      action: {
        label: s.undo,
        onPress: () => {
          clearTimeout(timer);
          if (!row) return;
          void restorePageRow(db, row).then(() => toast({ icon: 'checkmark-circle-outline', title: s.pageRestored }));
        },
      },
    });
    router.back();
  };

  const toggleImportant = async () => {
    if (!page) return;
    haptic();
    await setPageImportant(db, pageId, !page.important);
    await load();
  };

  if (!page) return <Screen title="">{null}</Screen>;
  const today = todayStr();
  const dir = detectLanguage(text) === 'ar' ? 'rtl' : 'ltr';
  const qa = page.qa === 1;

  // The author's text with its commentary, kept to read and understand: nothing to save, study or test.
  if (page.kind === 'read') {
    return (
      <Screen title={page.label}>
        <Section
          title={s.authorTextTitle}
          action={
            <Button
              small
              variant="secondary"
              icon={speaking ? 'stop' : 'volume-high-outline'}
              title={speaking ? s.stopListening : s.listen}
              onPress={listen}
            />
          }>
          <ListenSpeed />
          <Card>
            <Txt variant="reading" dir={dir}>
              {splitPoints(page.text)}
            </Txt>
          </Card>
        </Section>
        {page.explain?.trim() ? (
          <ExplainCard text={page.explain} />
        ) : (
          <Txt variant="caption" muted>
            {s.noExplain}
          </Txt>
        )}
        <Button small variant="danger" icon="trash-outline" title={s.deletePage} onPress={remove} />
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={page.label}>
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="caption" muted>
              {s.nextReview}
            </Txt>
            {page.studied_on ? (
              <Pill text={relativeDay(page.due ?? today, today, s)} />
            ) : (
              <Pill tone="muted" text={s.notStudied} />
            )}
          </Row>
          <Txt variant="caption" muted>
            {s.reviewsCount(page.reviews)}
          </Txt>
        </Card>

        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: !!page.important }}
          onPress={toggleImportant}
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.three,
            padding: Spacing.three,
            borderRadius: Radius.medium,
            borderWidth: 1.5,
            borderColor: page.important ? c.accent : c.border,
            backgroundColor: page.important ? c.accentSoft : c.card,
          }}>
          <Icon name={page.important ? 'star' : 'star-outline'} color={c.accent} />
          <View style={{ flex: 1 }}>
            <Txt bold>{s.importantLabel}</Txt>
            <Txt variant="caption" muted>
              {s.importantHint}
            </Txt>
          </View>
        </Pressable>

        {qa ? (
          <Section title={s.theQuestion}>
            <Input
              value={question}
              onChangeText={setQuestion}
              placeholder={s.questionTextPlaceholder}
              multiline
              dir={question && detectLanguage(question) === 'en' ? 'ltr' : 'rtl'}
              style={{ fontSize: 17, minHeight: 70 }}
            />
          </Section>
        ) : null}

        <Section
          title={qa ? s.theAnswerLabel : s.passage}
          action={
            text.trim() ? (
              <Button
                small
                variant="secondary"
                icon={speaking ? 'stop' : 'volume-high-outline'}
                title={speaking ? s.stopListening : s.listen}
                onPress={listen}
              />
            ) : null
          }>
          {text.trim() ? <ListenSpeed /> : null}
          {!text.trim() && !qa ? (
            <Txt variant="caption" muted>
              {s.addTextHint}
            </Txt>
          ) : null}
          <Input
            value={text}
            onChangeText={setText}
            placeholder={s.textPlaceholder}
            multiline
            dir={text ? dir : undefined}
            style={{ fontSize: 17, minHeight: 140 }}
          />
          {page.explain?.trim() ? <ExplainCard text={page.explain} /> : null}
          {beforeFix ? (
            <Card style={{ backgroundColor: c.accentSoft }}>
              <Txt>{s.aiFixed}</Txt>
              <Button small variant="ghost" icon="arrow-undo-outline" title={s.aiFixUndo} onPress={undoFix} />
            </Card>
          ) : aiAvailable() && text.trim() ? (
            <View style={{ gap: Spacing.one }}>
              <Button
                small
                variant="secondary"
                icon="sparkles-outline"
                title={s.aiFixReading}
                onPress={fixReading}
                loading={fixing}
              />
              <Txt variant="caption" muted>
                {s.aiFixHint}
              </Txt>
            </View>
          ) : null}
        </Section>

        {page.uri ? <PageView page={page} height={320} /> : null}

        {!qa && page.subject_mode !== 'verbatim' ? (
          <Section
            title={s.keywords}
            action={
              aiAvailable() && text.trim() ? (
                <Button
                  small
                  variant="secondary"
                  icon="sparkles-outline"
                  title={s.aiSuggest}
                  onPress={suggest}
                  loading={suggesting}
                />
              ) : null
            }>
            <Input placeholder={s.keywordsPlaceholder} value={keywords} onChangeText={setKeywords} multiline />
            <Input label={s.question} placeholder={s.questionPlaceholder} value={question} onChangeText={setQuestion} />
          </Section>
        ) : null}

        <Button icon={saved ? 'checkmark-done' : 'save-outline'} title={saved ? s.saved : s.save} onPress={save} />
        {page.text.trim() ? (
          <Button
            variant="secondary"
            icon="create-outline"
            title={getWriteStrings(settings.language, settings.gender).startWriting}
            onPress={() => router.push(`/write?page=${pageId}`)}
          />
        ) : null}

        <Row gap={Spacing.two}>
          {page.studied_on ? (
            <Button style={{ flex: 1 }} small variant="ghost" icon="refresh" title={s.resetProgress} onPress={reset} />
          ) : null}
          <Button style={{ flex: 1 }} small variant="danger" icon="trash-outline" title={s.deletePage} onPress={remove} />
        </Row>
      </Screen>
    </KeyboardAvoidingView>
  );
}
