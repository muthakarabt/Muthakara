import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { KeyPointsImport } from '@/components/key-points-import';
import { useRewards } from '@/components/rewards';
import { Button, Card, Icon, Input, Pill, ProgressBar, Row, Screen, Txt } from '@/components/ui';
import { Radius, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { HelperError, type HelperErrorCode, aiAvailable, aiSplit, type AiPart } from '@/lib/claude-helper';
import { useApp } from '@/lib/app-context';
import { addPages, countPages, getRecallPrefs, type NewPage } from '@/lib/db';
import { clearPendingImages, getPendingImages } from '@/lib/import-queue';
import { extensionOf, persistFile } from '@/lib/media';
import { useReader } from '@/lib/reader';
import { cleanOcrText, detectLanguage, splitIntoParts } from '@/lib/text';
import { openCheckout } from '@/lib/subscribe';

type Ocr = { status: 'reading' | 'ready' | 'failed'; progress: number; text: string };

/**
 * Turns photos (or pasted text) into study parts: reads the text from each
 * photo, lets the user fix it, then splits it into short parts.
 * `?subject=ID` for the photos queued on the subject screen, `&mode=text` to paste text.
 */
export default function ImportScreen() {
  const { subject, mode } = useLocalSearchParams<{ subject: string; mode?: string }>();
  const subjectId = Number(subject);
  const db = useSQLiteContext();
  const { s, settings } = useApp();
  const { toast } = useRewards();
  const c = useTheme();
  const [uris] = useState(() => (mode === 'text' ? [] : getPendingImages(subjectId)));
  const [index, setIndex] = useState(0);
  const engine = useReader();
  const [ocr, setOcr] = useState<Ocr>({ status: 'reading', progress: 0, text: '' });
  const [text, setRawText] = useState('');
  // Parts written by Claude (with key words and a question); cleared when the text is edited.
  const [aiParts, setAiParts] = useState<AiPart[] | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<HelperErrorCode | null>(null);
  const setText = (value: string) => {
    setRawText(value);
    setAiParts(null);
  };
  // Word-for-word subjects (duas, Quran, poetry) are learnt by repetition, so their parts get no key words or questions.
  const [verbatim, setVerbatim] = useState(false);
  useEffect(() => {
    getRecallPrefs(db, subjectId).then((p) => setVerbatim(p.mode === 'verbatim'));
  }, [db, subjectId]);
  const [saving, setSaving] = useState(false);
  const [added, setAdded] = useState(0);

  const textMode = mode === 'text';
  // Book photos give only their important points, unless the student picked the whole text.
  const [full, setFull] = useState(false);
  const pointsMode = !textMode && !full && uris.length > 0 && aiAvailable() && settings.importStyle === 'points';
  const uri = uris[index];
  const total = uris.length;

  // Read the current photo's text once the engine is ready.
  const { status: engineStatus, recognize } = engine;
  useEffect(() => {
    if (textMode || pointsMode || !uri || engineStatus !== 'ready') return;
    let alive = true;
    recognize(uri, (p) => {
      if (alive) setOcr((o) => ({ ...o, progress: p }));
    })
      .then((raw) => {
        if (!alive) return;
        const clean = cleanOcrText(raw);
        setOcr({ status: clean ? 'ready' : 'failed', progress: 1, text: clean });
        setText(clean);
      })
      .catch(() => {
        if (alive) setOcr({ status: 'failed', progress: 0, text: '' });
      });
    return () => {
      alive = false;
    };
  }, [uri, textMode, pointsMode, engineStatus, recognize]);

  // The engine itself could not start (e.g. no internet on the phone).
  const failed = ocr.status === 'failed' || (!textMode && engineStatus === 'failed');
  const reading = !textMode && !failed && ocr.status === 'reading';

  const parts: AiPart[] = aiParts ?? splitIntoParts(text.trim()).map((p) => ({ text: p, keywords: '', question: '' }));

  const organize = async () => {
    setAiError(null);
    setAiBusy(true);
    try {
      const result = await aiSplit(text.trim());
      if (result.length) setAiParts(verbatim ? result.map((p) => ({ text: p.text, keywords: '', question: '' })) : result);
      else setAiError('failed');
    } catch (e) {
      setAiError(e instanceof HelperError ? e.code : 'failed');
    } finally {
      setAiBusy(false);
    }
  };
  const finished = (count: number) => {
    clearPendingImages();
    if (count > 0) toast({ icon: 'checkmark-circle', title: s.partsCount(count) });
    router.back();
  };

  const advance = (count: number) => {
    const sum = added + count;
    if (textMode || index + 1 >= total) {
      finished(sum);
      return;
    }
    setAdded(sum);
    setIndex(index + 1);
    setText('');
    setOcr({ status: 'reading', progress: 0, text: '' });
  };

  const save = async (withText: boolean) => {
    setSaving(true);
    try {
      const n = (await countPages(db, subjectId)) + 1;
      let pages: NewPage[] = [];
      if (textMode) {
        const label = s.textN(n);
        pages = parts.map((p, i) => ({ kind: 'text', uri: '', label: s.partOf(label, i + 1, parts.length), ...p }));
      } else {
        const stored = await persistFile(uri, extensionOf(uri, 'jpg'));
        const label = s.imageN(n);
        if (withText && parts.length) {
          pages = parts.map((p, i) => ({
            // On the web the photo is stored inline, so keep one copy (on the first part) to save space.
            kind: Platform.OS === 'web' && i > 0 ? 'text' : 'image',
            uri: Platform.OS === 'web' && i > 0 ? '' : stored,
            label: s.partOf(label, i + 1, parts.length),
            ...p,
          }));
        } else {
          pages = [{ kind: 'image', uri: stored, label }];
        }
      }
      await addPages(db, subjectId, pages);
      advance(pages.length);
    } finally {
      setSaving(false);
    }
  };

  if (!textMode && total === 0) {
    return (
      <Screen title={s.importTitle}>
        <Txt muted center>
          {s.noPages}
        </Txt>
      </Screen>
    );
  }

  if (pointsMode) {
    return (
      <Screen title={s.importTitle} right={total > 1 ? <Pill text={`${total}`} icon="images-outline" /> : null}>
        <Image
          source={{ uri: uris[0] }}
          style={{ width: '100%', height: 220, borderRadius: Radius.large, backgroundColor: c.card }}
          contentFit="contain"
        />
        <KeyPointsImport subjectId={subjectId} uris={uris} onFull={() => setFull(true)} />
      </Screen>
    );
  }

  const dir = detectLanguage(text) === 'ar' ? 'rtl' : 'ltr';

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen title={textMode ? s.pasteTitle : s.importTitle} right={total > 1 ? <Pill text={`${index + 1}/${total}`} /> : null}>
        {!textMode ? (
          <Animated.View key={uri} entering={FadeIn} style={{ gap: Spacing.three }}>
            {total > 1 ? (
              <Txt variant="caption" muted>
                {s.imageXofY(index + 1, total)}
              </Txt>
            ) : null}
            <Image
              source={{ uri }}
              style={{ width: '100%', height: 220, borderRadius: Radius.large, backgroundColor: c.card }}
              contentFit="contain"
            />
          </Animated.View>
        ) : null}

        {engine.element}
        {reading ? (
          <Card>
            <Row>
              <ActivityIndicator color={c.primary} />
              <Txt style={{ flex: 1 }}>{engine.usingClaude
                  ? s.aiUsingClaude
                  : ocr.progress > 0
                    ? s.readingProgress(Math.round(ocr.progress * 100))
                    : s.reading}</Txt>
            </Row>
            <ProgressBar value={ocr.progress} height={6} />
          </Card>
        ) : null}

        {!textMode && failed ? (
          <Card tone="warning">
            <Row align="flex-start">
              <Icon name="information-circle-outline" color={c.warning} />
              <Txt variant="caption" style={{ flex: 1 }}>
                {engineStatus === 'failed' ? s.ocrUnavailable : s.ocrFailed}
              </Txt>
            </Row>
          </Card>
        ) : null}

        {!reading ? (
          <View style={{ gap: Spacing.three }}>
            {ocr.status === 'ready' && !textMode ? (
              <Txt variant="caption" muted>
                {s.checkText}
              </Txt>
            ) : null}
            <Input
              value={text}
              onChangeText={setText}
              placeholder={s.textPlaceholder}
              multiline
              dir={text ? dir : undefined}
              style={{ minHeight: 200, fontSize: 17 }}
            />
            {parts.length > 0 && !aiParts ? <Pill icon="layers-outline" text={s.partsPreview(parts.length)} /> : null}
            {aiAvailable() && text.trim() && !aiParts ? (
              <View style={{ gap: Spacing.one }}>
                <Button
                  variant="secondary"
                  icon="sparkles-outline"
                  title={aiBusy ? s.aiOrganizing : s.aiOrganize}
                  onPress={organize}
                  loading={aiBusy}
                  disabled={saving}
                />
                {aiError ? (
                  <Card style={{ gap: Spacing.two }}>
                    <Txt variant="caption">{s.aiErrors[aiError]}</Txt>
                    {aiError === 'sign_in' ? (
                      <Button variant="ghost" icon="person-circle-outline" title={s.aiSignIn} onPress={() => router.push('/account')} />
                    ) : aiError === 'free_used' ? (
                      <Button variant="ghost" icon="star-outline" title={s.aiSubscribe} onPress={() => void openCheckout()} />
                    ) : null}
                  </Card>
                ) : (
                  <Txt variant="caption" muted>
                    {verbatim ? s.aiOrganizeHintPlain : s.aiOrganizeHint}
                  </Txt>
                )}
              </View>
            ) : null}
            {aiParts ? (
              <View style={{ gap: Spacing.two }}>
                <Pill icon="sparkles-outline" text={verbatim ? s.aiReadyPlain(aiParts.length) : s.aiReady(aiParts.length)} />
                {aiParts.map((p, i) => (
                  <Card key={i}>
                    <Txt dir={dir}>{p.text}</Txt>
                    {p.keywords ? (
                      <Txt variant="caption" muted dir={dir}>
                        {`${s.keywords}: ${p.keywords}`}
                      </Txt>
                    ) : null}
                    {p.question ? (
                      <Txt variant="caption" dir={dir}>
                        {`${s.question}: ${p.question}`}
                      </Txt>
                    ) : null}
                  </Card>
                ))}
              </View>
            ) : null}
            <Button
              title={s.saveText}
              icon="checkmark"
              onPress={() => save(true)}
              loading={saving}
              disabled={parts.length === 0 || aiBusy}
            />
            {!textMode ? (
              <Button variant="ghost" icon="image-outline" title={s.saveImageOnly} onPress={() => save(false)} disabled={saving} />
            ) : null}
          </View>
        ) : null}
      </Screen>
    </KeyboardAvoidingView>
  );
}
