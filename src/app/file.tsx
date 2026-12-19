import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useSaveNudge } from '@/components/save-nudge';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { useRewards } from '@/components/rewards';
import { Button, Card, Icon, Input, ProgressBar, Row, Screen, Section, Segmented, Txt, haptic, notify } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { useApp } from '@/lib/app-context';
import { useAccount } from '@/lib/account';
import { AiError } from '@/lib/ai';
import { FIX_QA_PAGES, HelperError, aiAuthorText, aiAvailable, aiFixQuestions, aiFixReading } from '@/lib/claude-helper';
import { cloudRead } from '@/lib/cloud-ai';
import { addPages, type NewPage } from '@/lib/db';
import { applyFix, guessKind, memorizeText, type FoundKind } from '@/lib/found-kind';
import { takePendingFile } from '@/lib/import-queue';
import { suggestBookKind, type BookKind } from '@/lib/book-kind';
import { keyPoints, keyPointsEnabled, pointsFor } from '@/lib/key-points';
import { MATN_PAGES, explainOf, matnBatches, matnContext, type AuthorPassage } from '@/lib/matn';
import { persistFile } from '@/lib/media';
import { useOcr } from '@/lib/ocr';
import { organize, type FoundQuestion, type Lesson } from '@/lib/organize';
import { MAX_PDF_PAGES, checkRange, defaultRange, type PdfRange } from '@/lib/pdf-range';
import { looksGarbled } from '@/lib/text-quality';
import { detectLanguage, splitIntoParts } from '@/lib/text';

type Choice = { include: boolean; important: boolean };
/**
 * A lesson. For the author's text, `explain` is the commentator's explanation of it: the two are
 * saved together as one page to read and understand ('read'), never studied or tested.
 */
type ShownLesson = Lesson & { explain?: string };
type AuthorBatch = { pages: number[]; passages: AuthorPassage[] };
/**
 * How the pages are organised: see the switch on the results. 'points': only the important
 * points of each page are kept to study (behind EXPO_PUBLIC_PDF_KEY_POINTS), not the whole page.
 */
type QuestionMode = 'points' | 'marked' | 'all' | 'matn';
/** The modes worked out on the device, without AI. */
type FreeMode = Exclude<QuestionMode, 'matn'>;

/** A lesson cut down to its important points: each point is one part to study. */
function toKeyPoints(l: Lesson): Lesson {
  const pages = l.from !== undefined && l.to !== undefined ? l.to - l.from + 1 : 1;
  const points = keyPoints(l.text, pointsFor(pages));
  return points.length ? { ...l, text: points.join('\n'), parts: points } : l;
}
/**
 * A pair found in the file and where it goes: a question card, or (the author's explanation,
 * even when phrased as a question) a passage to memorise. `decided`: the student chose it.
 */
type FoundItem = FoundQuestion & { kind: FoundKind; warning?: string; decided?: boolean };
type State =
  | { step: 'counting' }
  | { step: 'choose'; total: number }
  | { step: 'reading'; progress: number; page: number }
  | {
      step: 'done';
      lessons: ShownLesson[];
      questions: FoundItem[];
      range: PdfRange;
      total: number;
      /** The text of every page read, from `range.from` on; '' for a page left out. */
      pages: string[];
      /** Page numbers left out because they still read as nonsense. */
      skipped: number[];
    }
  | { step: 'failed'; reason: 'unreadable' | 'too-big' };

/** Undoing an AI fix brings back the old text; a list the student chose for it stays. */
const undoFix = (now: FoundItem, before: FoundItem): FoundItem =>
  now.decided ? { ...before, kind: now.kind, decided: true } : before;

/** A passage to memorise, in the author's words, split into short parts. */
const memorizeParts = (q: FoundQuestion) => splitIntoParts(memorizeText(q));

/**
 * A whole PDF: reads up to 20 pages (a short file whole; for a longer one the
 * student picks which pages), splits them into lessons (by headings, or by page)
 * and pulls out question/answer pairs, then asks what the teacher stressed.
 * `?subject=ID`; the file comes from the subject screen through the import queue.
 */
export default function FileScreen() {
  const { subject } = useLocalSearchParams<{ subject: string }>();
  const subjectId = Number(subject);
  const db = useSQLiteContext();
  const { guard: guardSave, card: saveNudgeCard } = useSaveNudge();
  const { s, settings } = useApp();
  const { signedIn } = useAccount();
  const { toast } = useRewards();
  const c = useTheme();
  const engine = useOcr();
  const [file] = useState(() => takePendingFile(subjectId));
  const [progress, setState] = useState<State>({ step: 'counting' });
  const [lessonPicks, setLessonPicks] = useState<Choice[]>([]);
  const [questionPicks, setQuestionPicks] = useState<Choice[]>([]);
  const [saving, setSaving] = useState(false);
  const [pageCount, setPageCount] = useState(0);
  const [fromText, setFromText] = useState('1');
  const [toText, setToText] = useState(String(MAX_PDF_PAGES));
  const [rangeError, setRangeError] = useState<'invalid' | 'too-many' | null>(null);
  /**
   * 'marked' (the default): the explanation comes first and stays whole for memorising, and only
   * pairs the author marked "س" / "ج" become questions. 'all': questions are also taken out of it.
   */
  const [questionMode, setQuestionMode] = useState<QuestionMode>('marked');
  /** The kind of book the text looks like, suggested once after reading; the student can change it. */
  const [suggested, setSuggested] = useState<BookKind | null>(null);
  /** 'matn': the author's text the AI copied from the page photos, one string per request; kept so switching back costs nothing. */
  const [authorTexts, setAuthorTexts] = useState<AuthorBatch[] | null>(null);
  const [readingAuthor, setReadingAuthor] = useState<{ done: number; of: number } | null>(null);
  const [aiReading, setAiReading] = useState<{ done: number; of: number } | null>(null);
  /** The question being fixed by the AI, and each fixed question as it was before, for going back. */
  const [fixingQ, setFixingQ] = useState<number | null>(null);
  const [beforeFixQ, setBeforeFixQ] = useState<Record<number, FoundItem>>({});
  const [beforeFixL, setBeforeFixL] = useState<Record<number, ShownLesson>>({});
  /** Progress of "fix all": requests done of all. */
  const [fixingAll, setFixingAll] = useState<{ done: number; of: number } | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const { status, readPdf, pageCount: countPages } = engine;

  /** Splits the pages read into lessons and questions; a page that still reads as nonsense is left out. */
  const finish = useCallback(
    (pages: string[], from: number, total: number, chosen?: FreeMode) => {
      // The first time, the kind of book suggests how to organise it; after that the student's choice.
      // With the flag on, every kind of book starts with its important points, except a sheet of
      // questions and answers, whose questions are already the points.
      let mode: FreeMode = chosen ?? (questionMode === 'matn' ? (keyPointsEnabled() ? 'points' : 'marked') : questionMode);
      if (!chosen && suggested === null) {
        const kind = suggestBookKind(pages);
        setSuggested(kind);
        mode = kind === 'all' ? 'all' : keyPointsEnabled() ? 'points' : 'marked';
      }
      if (mode !== questionMode) setQuestionMode(mode);
      const skipped = pages.flatMap((p, i) => (p.trim() && looksGarbled(p) ? [from + i] : []));
      const usable = pages.map((p) => (looksGarbled(p) ? '' : p));
      const found = organize(usable, (n) => s.pageN(n + from - 1), { questions: mode === 'all' ? 'all' : 'marked' });
      const lessons = found.lessons
        .filter((l) => !looksGarbled(`${l.title} ${l.text}`))
        .map((l) => (mode === 'points' ? toKeyPoints(l) : l));
      const questions: FoundItem[] = found.questions
        .filter((q) => !looksGarbled(`${q.question} ${q.answer}`))
        .map((q) => ({ ...q, kind: guessKind(q) }));
      if (lessons.length === 0 && questions.length === 0 && skipped.length === 0) {
        setState({ step: 'failed', reason: 'unreadable' });
        return;
      }
      setLessonPicks(lessons.map(() => ({ include: true, important: false })));
      setQuestionPicks(questions.map(() => ({ include: true, important: false })));
      setBeforeFixQ({});
      setState({ step: 'done', lessons, questions, range: { from, to: from + pages.length - 1 }, total, pages, skipped });
    },
    [s, questionMode, suggested],
  );

  /** Reads the pages left out with the built-in AI (one free use each), until done or the uses run out. */
  const readHardPages = async () => {
    if (!file || progress.step !== 'done' || progress.skipped.length === 0) return;
    const { pages, range, total, skipped } = progress;
    const next = [...pages];
    setAiReading({ done: 0, of: skipped.length });
    let stop: string | null = null;
    for (let i = 0; i < skipped.length; i++) {
      const n = skipped[i];
      try {
        const url = await engine.pageImage(file.uri, n);
        const text = await cloudRead(settings.deviceId, {
          mediaType: 'image/jpeg',
          base64: url.slice(url.indexOf(',') + 1),
        });
        if (text.trim()) next[n - range.from] = text;
      } catch (e) {
        const kind = e instanceof AiError ? e.kind : 'other';
        stop =
          kind === 'sign_in' || kind === 'free_used' || kind === 'limit' || kind === 'daily_limit' || kind === 'network'
            ? s.aiErrors[kind]
            : s.aiErrors.failed;
        break;
      }
      if (!alive.current) return;
      setAiReading({ done: i + 1, of: skipped.length });
    }
    setAiReading(null);
    if (!alive.current) return;
    if (stop) notify(stop);
    finish(next, range.from, total);
  };

  const read = useCallback(
    (range: PdfRange, total: number) => {
      if (!file) return;
      setState({ step: 'reading', progress: 0, page: range.from });
      readPdf(
        file.uri,
        (progress, page) => {
          if (alive.current) setState({ step: 'reading', progress, page });
        },
        range,
      )
        .then(({ pages, from }) => {
          if (alive.current) finish(pages, from, total);
        })
        .catch((e: Error) => {
          if (alive.current) setState({ step: 'failed', reason: e.message === 'too-big' ? 'too-big' : 'unreadable' });
        });
    },
    [file, readPdf, finish],
  );

  // First count the pages: a short file is read whole, a long one asks which pages.
  useEffect(() => {
    if (!file || status !== 'ready') return;
    countPages(file.uri)
      .then((total) => {
        if (!alive.current) return;
        setPageCount(total);
        if (total <= 0) setState({ step: 'failed', reason: 'unreadable' });
        else if (total <= MAX_PDF_PAGES) read(defaultRange(total), total);
        else setState({ step: 'choose', total });
      })
      .catch((e: Error) => {
        if (alive.current) setState({ step: 'failed', reason: e.message === 'too-big' ? 'too-big' : 'unreadable' });
      });
    // Only once the engine is ready; `read` changes with the language and must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, status, countPages]);

  const startChosen = () => {
    if (progress.step !== 'choose') return;
    const check = checkRange(fromText, toText, progress.total);
    if (!check.ok) {
      haptic('error');
      setRangeError(check.reason);
      return;
    }
    setRangeError(null);
    read(check.range, progress.total);
  };

  // The reading engine itself could not start (e.g. the phone is offline).
  const state: State =
    status === 'failed' && (progress.step === 'reading' || progress.step === 'counting')
      ? { step: 'failed', reason: 'unreadable' }
      : progress;

  const saveOrganized = () => guardSave(saveOrganizedNow);
  const saveOrganizedNow = async () => {
    if (state.step !== 'done') return;
    setSaving(true);
    try {
      const pages: NewPage[] = [];
      state.questions.forEach((q, i) => {
        const pick = questionPicks[i];
        if (!pick?.include) return;
        if (q.kind === 'memorize') {
          // The author's explanation: memorised in his words, part by part, never asked as a question.
          const parts = memorizeParts(q);
          parts.forEach((part, j) => {
            pages.push({
              kind: 'text',
              uri: '',
              label: s.partOf(q.lesson || s.memorizeTitle, j + 1, parts.length),
              text: part,
              important: pick.important,
            });
          });
          return;
        }
        pages.push({
          kind: 'text',
          uri: '',
          label: q.lesson ? `${s.questionCard} · ${q.lesson}` : s.questionCard,
          question: q.question,
          text: q.answer,
          qa: true,
          important: pick.important,
        });
      });
      state.lessons.forEach((l, i) => {
        const pick = lessonPicks[i];
        if (!pick?.include) return;
        if (l.explain !== undefined) {
          // The author's text is studied and tested; the commentary under it is to understand, never tested.
          pages.push({ kind: 'text', uri: '', label: l.title, text: l.text, explain: l.explain, important: pick.important });
          return;
        }
        l.parts.forEach((part, j) => {
          pages.push({
            kind: 'text',
            uri: '',
            label: s.partOf(l.title, j + 1, l.parts.length),
            text: part,
            important: pick.important,
          });
        });
      });
      // Stressed parts first, so a short session covers them.
      pages.sort((a, b) => Number(!!b.important) - Number(!!a.important));
      await addPages(db, subjectId, pages);
      haptic('success');
      toast({ icon: 'checkmark-circle', title: s.partsCount(pages.length) });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  /** The old way: each page becomes a card to look at, with no text. */
  const saveAsPages = () => guardSave(saveAsPagesNow);
  const saveAsPagesNow = async () => {
    if (!file) return;
    setSaving(true);
    try {
      const uri = await persistFile(file.uri, 'pdf');
      const n = Math.min(500, Math.max(1, pageCount));
      const list: NewPage[] = [];
      for (let i = 1; i <= n; i++) list.push({ kind: 'pdf', uri, label: s.pageN(i) });
      await addPages(db, subjectId, list);
      toast({ icon: 'document-text-outline', title: s.pagesCount(list.length) });
      router.back();
    } finally {
      setSaving(false);
    }
  };

  if (!file) {
    return (
      <Screen title={s.fileTitle}>
        <Txt muted center>
          {s.noPages}
        </Txt>
      </Screen>
    );
  }

  /** The AI fixes one found question and its answer; the result shows in the list to check before saving. One free use. */
  const fixQuestion = async (i: number) => {
    if (state.step !== 'done' || fixingQ !== null) return;
    const q = state.questions[i];
    setFixingQ(i);
    try {
      const fixed = await aiFixReading(q.answer, q.question);
      if (!alive.current) return;
      setBeforeFixQ((b) => ({ ...b, [i]: b[i] ?? q }));
      setState((st) =>
        st.step === 'done'
          ? { ...st, questions: st.questions.map((x, j) => (j === i ? { ...x, question: fixed.question || x.question, answer: fixed.text } : x)) }
          : st,
      );
    } catch (e) {
      notify(s.aiErrors[e instanceof HelperError ? e.code : 'failed']);
    } finally {
      if (alive.current) setFixingQ(null);
    }
  };

  /**
   * The lessons and questions chosen, grouped by the PDF pages they came from, a few pages per
   * request: each request sends the photos of its pages with their lessons and questions, so the
   * AI copies them exactly as printed. A lesson longer than FIX_QA_PAGES pages is left as it is.
   * One free use per request.
   */
  const fixAllBatches = () => {
    if (state.step !== 'done') return [];
    const pdf = (n: number) => state.range.from + n - 1;
    const items: { pages: number[]; q?: number; l?: number }[] = [];
    state.questions.forEach((q, i) => {
      if (questionPicks[i]?.include) items.push({ pages: [pdf(q.page)], q: i });
    });
    state.lessons.forEach((l, i) => {
      // In 'points' the lesson is only some sentences of its pages: fixing it from the photos would bring the whole page back.
      if (questionMode === 'points' || !lessonPicks[i]?.include || l.explain !== undefined || l.from === undefined || l.to === undefined) return;
      const pages = Array.from({ length: l.to - l.from + 1 }, (_, k) => pdf(l.from! + k));
      if (pages.length <= FIX_QA_PAGES) items.push({ pages, l: i });
    });
    items.sort((a, b) => a.pages[0] - b.pages[0]);
    const batches: { pages: number[]; qIdx: number[]; lIdx: number[] }[] = [];
    let cur: { pages: number[]; qIdx: number[]; lIdx: number[] } | null = null;
    for (const it of items) {
      const merged = new Set([...(cur?.pages ?? []), ...it.pages]);
      if (!cur || merged.size > FIX_QA_PAGES) {
        cur = { pages: [], qIdx: [], lIdx: [] };
        batches.push(cur);
      }
      cur.pages = [...new Set([...cur.pages, ...it.pages])].sort((a, b) => a - b);
      if (it.q !== undefined) cur.qIdx.push(it.q);
      if (it.l !== undefined) cur.lIdx.push(it.l);
    }
    return batches;
  };

  const fixAllQuestions = async () => {
    if (!file || state.step !== 'done' || fixingAll || fixingQ !== null) return;
    const batches = fixAllBatches();
    if (batches.length === 0) return;
    const originalQ = state.questions;
    const originalL = state.lessons;
    setFixingAll({ done: 0, of: batches.length });
    try {
      for (let b = 0; b < batches.length; b++) {
        const { pages, qIdx, lIdx } = batches[b];
        const images: string[] = [];
        for (const n of pages) {
          const url = await engine.pageImage(file.uri, n);
          images.push(url.slice(url.indexOf(',') + 1));
        }
        const fixed = await aiFixQuestions(
          [
            ...qIdx.map((i) => ({ question: originalQ[i].question, answer: originalQ[i].answer })),
            ...lIdx.map((i) => ({ question: originalL[i].title, answer: originalL[i].text })),
          ],
          images,
        );
        if (!alive.current) return;
        const qFixed = fixed.slice(0, qIdx.length);
        const lFixed = fixed.slice(qIdx.length);
        setBeforeFixQ((before) => {
          const next = { ...before };
          for (const i of qIdx) next[i] ??= originalQ[i];
          return next;
        });
        setBeforeFixL((before) => {
          const next = { ...before };
          for (const i of lIdx) next[i] ??= originalL[i];
          return next;
        });
        setState((st) =>
          st.step === 'done'
            ? {
                ...st,
                questions: st.questions.map((x, j) => {
                  const k = qIdx.indexOf(j);
                  return k < 0 || !qFixed[k] ? x : applyFix(x, qFixed[k]);
                }),
                lessons: st.lessons.map((x, j) => {
                  const k = lIdx.indexOf(j);
                  if (k < 0 || !lFixed[k]?.answer) return x;
                  const text = lFixed[k].answer;
                  return { ...x, text, parts: splitIntoParts(text) };
                }),
              }
            : st,
        );
        setFixingAll({ done: b + 1, of: batches.length });
      }
    } catch (e) {
      notify(s.aiErrors[e instanceof HelperError ? e.code : 'failed']);
    } finally {
      if (alive.current) setFixingAll(null);
    }
  };

  const undoAllFixes = () => {
    setState((st) =>
      st.step === 'done'
        ? {
            ...st,
            questions: st.questions.map((x, j) => (beforeFixQ[j] ? undoFix(x, beforeFixQ[j]) : x)),
            lessons: st.lessons.map((x, j) => (beforeFixL[j] ? beforeFixL[j] : x)),
          }
        : st,
    );
    setBeforeFixQ({});
    setBeforeFixL({});
  };

  const undoFixQuestion = (i: number) => {
    const old = beforeFixQ[i];
    if (!old) return;
    setState((st) => (st.step === 'done' ? { ...st, questions: st.questions.map((x, j) => (j === i ? undoFix(x, old) : x)) } : st));
    setBeforeFixQ(({ [i]: _, ...rest }) => rest);
  };

  /** The student moves a found pair to memorising or keeps it as a question; the AI will not change it back. */
  const setKind = (i: number, kind: FoundKind) => {
    haptic();
    setState((st) =>
      st.step === 'done'
        ? { ...st, questions: st.questions.map((x, j) => (j === i ? { ...x, kind, decided: true } : x)) }
        : st,
    );
  };

  /** Organises the same pages again, with or without the questions taken out of the explanation. */
  const changeQuestionMode = (mode: QuestionMode) => {
    if (state.step !== 'done' || mode === questionMode || fixingAll || fixingQ !== null || readingAuthor) return;
    haptic();
    if (mode === 'matn') {
      readAuthorText();
      return;
    }
    setQuestionMode(mode);
    finish(state.pages, state.range.from, state.total, mode);
  };

  /** Shows the author's text as the lessons to memorise, with no questions. */
  const showAuthorText = (batches: AuthorBatch[]) => {
    if (state.step !== 'done') return;
    const lessons: ShownLesson[] = batches.flatMap((b) =>
      b.passages.map((p) => ({
        title: s.pageN(b.pages[0]),
        text: p.text,
        parts: [p.text],
        explain: explainOf(p, s.refersLabel),
      })),
    );
    setLessonPicks(lessons.map(() => ({ include: true, important: false })));
    setQuestionPicks([]);
    setBeforeFixQ({});
    setQuestionMode('matn');
    setState({ ...state, lessons, questions: [] });
  };

  /**
   * The AI looks at the photos of the pages read, a few per request (one free use each), and copies
   * only the author's own words, leaving out the commentator. Stops at the first error.
   */
  const readAuthorText = async () => {
    if (!file || state.step !== 'done') return;
    if (authorTexts) {
      showAuthorText(authorTexts);
      return;
    }
    const batches = matnBatches(state.range.from, state.range.to, MATN_PAGES);
    const texts: AuthorBatch[] = [];
    setReadingAuthor({ done: 0, of: batches.length });
    try {
      for (let b = 0; b < batches.length; b++) {
        const images: string[] = [];
        for (const n of batches[b]) {
          const url = await engine.pageImage(file.uri, n);
          images.push(url.slice(url.indexOf(',') + 1));
        }
        // The author's text read so far goes along, so "these three" on these pages can be found.
        const passages = await aiAuthorText(images, matnContext(texts.flatMap((t) => t.passages)));
        if (!alive.current) return;
        texts.push({ pages: batches[b], passages });
        setReadingAuthor({ done: b + 1, of: batches.length });
      }
    } catch (e) {
      notify(s.aiErrors[e instanceof HelperError ? e.code : 'failed']);
    } finally {
      if (alive.current) setReadingAuthor(null);
    }
    if (!alive.current) return;
    // Only a full read is kept: a partial one would leave pages out without saying so.
    if (texts.length === batches.length) {
      if (texts.every((t) => t.passages.length === 0)) {
        notify(s.authorTextNone);
        return;
      }
      setAuthorTexts(texts);
      showAuthorText(texts);
    }
  };

  const toggle = (which: 'lesson' | 'question', i: number, key: keyof Choice) => {
    haptic();
    const set = which === 'lesson' ? setLessonPicks : setQuestionPicks;
    set((picks) => picks.map((p, j) => (j === i ? { ...p, [key]: !p[key] } : p)));
  };

  /**
   * Under a found pair: the warning when its question is unclear on its own, the choice when
   * it may be explanation rather than a question, and a way to move it between the two lists.
   */
  const kindControls = (i: number, item: FoundItem, dir: 'rtl' | 'ltr') => {
    if (item.kind === 'memorize') {
      return (
        <View style={{ alignSelf: 'flex-start', marginTop: Spacing.one }}>
          <Button small variant="ghost" icon="help-circle-outline" title={s.keepAsQuestion} onPress={() => setKind(i, 'question')} />
        </View>
      );
    }
    return (
      <View style={{ gap: Spacing.one, marginTop: Spacing.one }}>
        {item.warning ? (
          <Row align="flex-start" gap={Spacing.one}>
            <Icon name="alert-circle-outline" size={18} color={c.warning} />
            <Txt variant="caption" dir={dir} style={{ flex: 1, color: c.warning }}>
              {s.unclearQuestion(item.warning)}
            </Txt>
          </Row>
        ) : null}
        {item.kind === 'unsure' ? (
          <>
            <Txt variant="caption" style={{ color: c.primary }}>
              {s.unsureAsk}
            </Txt>
            <Row gap={Spacing.two} style={{ flexWrap: 'wrap' }}>
              <Button small variant="secondary" icon="repeat-outline" title={s.memorizeWhole} onPress={() => setKind(i, 'memorize')} />
              <Button small variant="ghost" icon="help-circle-outline" title={s.keepAsQuestion} onPress={() => setKind(i, 'question')} />
            </Row>
          </>
        ) : (
          <View style={{ alignSelf: 'flex-start' }}>
            <Button small variant="ghost" icon="repeat-outline" title={s.moveToMemorize} onPress={() => setKind(i, 'memorize')} />
          </View>
        )}
      </View>
    );
  };

  const row = (which: 'lesson' | 'question', i: number, title: string, sub: string) => {
    const pick = (which === 'lesson' ? lessonPicks : questionPicks)[i];
    if (!pick) return null;
    const fixed = which === 'question' && !!beforeFixQ[i];
    const item = which === 'question' && state.step === 'done' ? state.questions[i] : undefined;
    const canFix = which === 'question' && pick.include && aiAvailable();
    const dir = detectLanguage(title + ' ' + sub) === 'ar' ? 'rtl' : 'ltr';
    return (
      <Card key={`${which}${i}`} style={{ padding: Spacing.three, opacity: pick.include ? 1 : 0.55 }}>
        <Row align="flex-start">
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: pick.include }}
            accessibilityLabel={title}
            onPress={() => toggle(which, i, 'include')}
            hitSlop={8}>
            <Icon name={pick.include ? 'checkbox' : 'square-outline'} color={c.primary} />
          </Pressable>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt bold dir={dir} numberOfLines={fixed ? undefined : 3}>
              {title}
            </Txt>
            <Txt variant="caption" muted dir={dir} numberOfLines={fixed || item?.kind === 'memorize' ? undefined : 2}>
              {sub}
            </Txt>
            {item ? kindControls(i, item, dir) : null}
            {fixed ? (
              <Row gap={Spacing.two} style={{ marginTop: Spacing.one, flexWrap: 'wrap' }}>
                <Txt variant="caption" style={{ color: c.primary }}>
                  {s.aiFixedQuestion}
                </Txt>
                <Button small variant="ghost" icon="arrow-undo-outline" title={s.aiFixUndoShort} onPress={() => undoFixQuestion(i)} />
              </Row>
            ) : canFix ? (
              <View style={{ alignSelf: 'flex-start', marginTop: Spacing.one }}>
                <Button
                  small
                  variant="secondary"
                  icon="sparkles-outline"
                  title={s.aiFixQuestion}
                  onPress={() => fixQuestion(i)}
                  loading={fixingQ === i}
                  disabled={!!fixingAll || (fixingQ !== null && fixingQ !== i)}
                />
              </View>
            ) : null}
          </View>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: pick.important }}
            accessibilityLabel={s.importantLabel}
            onPress={() => toggle(which, i, 'important')}
            hitSlop={8}>
            <Icon name={pick.important ? 'star' : 'star-outline'} size={26} color={c.accent} />
          </Pressable>
        </Row>
      </Card>
    );
  };

  const chosen =
    state.step === 'done'
      ? state.lessons.reduce((n, l, i) => n + (lessonPicks[i]?.include ? l.parts.length : 0), 0) +
        state.questions.reduce(
          (n, q, i) => n + (questionPicks[i]?.include ? (q.kind === 'memorize' ? memorizeParts(q).length : 1) : 0),
          0,
        )
      : 0;
  const asked = state.step === 'done' ? state.questions.flatMap((q, i) => (q.kind === 'memorize' ? [] : [i])) : [];
  const toMemorize = state.step === 'done' ? state.questions.flatMap((q, i) => (q.kind === 'memorize' ? [i] : [])) : [];

  return (
    <Screen title={s.fileTitle}>
      {engine.element}
      <Row>
        <Icon name="document-text-outline" color={c.primary} />
        <Txt bold numberOfLines={1} style={{ flex: 1 }}>
          {file.name}
        </Txt>
      </Row>

      {state.step === 'counting' ? (
        <Card>
          <Row>
            <ActivityIndicator color={c.primary} />
            <Txt style={{ flex: 1 }}>{s.countingPages}</Txt>
          </Row>
        </Card>
      ) : null}

      {state.step === 'choose' ? (
        <Animated.View entering={FadeInDown} style={{ gap: Spacing.three }}>
          <Card>
            <Txt variant="heading">{s.pdfPagesTotal(state.total)}</Txt>
            <Txt variant="caption" muted>
              {s.pdfChooseHint(MAX_PDF_PAGES)}
            </Txt>
            <Row>
              <View style={{ flex: 1 }}>
                <Input
                  label={s.pdfFrom}
                  value={fromText}
                  onChangeText={(t) => {
                    setFromText(t);
                    setRangeError(null);
                  }}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  maxLength={4}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label={s.pdfTo}
                  value={toText}
                  onChangeText={(t) => {
                    setToText(t);
                    setRangeError(null);
                  }}
                  keyboardType="number-pad"
                  inputMode="numeric"
                  maxLength={4}
                />
              </View>
            </Row>
            {rangeError ? (
              <Txt variant="caption" style={{ color: c.warning }}>
                {rangeError === 'too-many' ? s.pdfTooManyPages(MAX_PDF_PAGES) : s.pdfBadRange(state.total)}
              </Txt>
            ) : null}
          </Card>
          <Button icon="book-outline" title={s.pdfReadPages} onPress={startChosen} />
        </Animated.View>
      ) : null}

      {state.step === 'reading' ? (
        <Card>
          <Row>
            <ActivityIndicator color={c.primary} />
            <Txt style={{ flex: 1 }}>{state.page > 0 ? s.readingFilePage(state.page) : s.readingFile}</Txt>
          </Row>
          <ProgressBar value={state.progress} height={6} />
          <Txt variant="caption" muted>
            {s.fileSlowHint}
          </Txt>
        </Card>
      ) : null}

      {state.step === 'failed' ? (
        <>
          <Card tone="warning">
            <Row align="flex-start">
              <Icon name="information-circle-outline" color={c.warning} />
              <Txt variant="caption" style={{ flex: 1 }}>
                {state.reason === 'too-big' ? s.fileTooBig : s.fileReadFailed}
              </Txt>
            </Row>
          </Card>
          {state.reason !== 'too-big' ? (
            <Button icon="document-outline" title={s.saveAsPages} onPress={saveAsPages} loading={saving} />
          ) : null}
        </>
      ) : null}

      {state.step === 'done' ? (
        <Animated.View entering={FadeInDown} style={{ gap: Spacing.four }}>
          <Card tone="primary">
            <Txt variant="heading">
              {s.fileOrganized(s.lessonsCount(state.lessons.length), s.questionsCount(asked.length))}
            </Txt>
            {state.range.to - state.range.from + 1 < state.total ? (
              <Txt variant="caption" muted>
                {s.pagesReadOf(state.range.from, state.range.to, state.total)}
              </Txt>
            ) : null}
            {state.skipped.length > 0 ? (
              <Txt variant="caption" muted>
                {s.pagesSkippedGarbled(state.skipped.length)}
              </Txt>
            ) : null}
            {state.skipped.length > 0 && settings.aiCloud && signedIn ? (
              aiReading ? (
                <Row>
                  <ActivityIndicator color={c.primary} />
                  <Txt variant="caption" style={{ flex: 1 }}>
                    {s.aiReadingPages(aiReading.done, aiReading.of)}
                  </Txt>
                </Row>
              ) : (
                <Button
                  small
                  variant="secondary"
                  icon="sparkles-outline"
                  title={s.aiReadHardPages(state.skipped.length)}
                  onPress={readHardPages}
                />
              )
            ) : null}
          </Card>

          <Card>
            <Txt bold>{s.bookKindTitle}</Txt>
            {/* With key points on, an ordinary book has no name of its own on the switch: nothing to suggest. */}
            {suggested && !(suggested === 'marked' && keyPointsEnabled()) ? (
              <Txt variant="caption" style={{ color: c.primary }}>
                {s.bookKindSuggested(
                  suggested === 'matn'
                    ? s.authorTextOnly
                    : suggested === 'all'
                      ? s.explanationAndQuestions
                      : s.explanationFirst,
                )}
              </Txt>
            ) : null}
            {suggested === 'matn' && questionMode !== 'matn' && aiAvailable() && !readingAuthor ? (
              <Button small icon="sparkles-outline" title={s.useAuthorText} onPress={() => changeQuestionMode('matn')} />
            ) : null}
            <Segmented
              options={[
                ...(keyPointsEnabled() ? [{ value: 'points' as const, label: s.keyPointsMode }] : []),
                { value: 'marked' as const, label: keyPointsEnabled() ? s.wholeText : s.explanationFirst },
                { value: 'all' as const, label: s.explanationAndQuestions },
                ...(aiAvailable() ? [{ value: 'matn' as const, label: s.authorTextOnly }] : []),
              ]}
              value={questionMode}
              onChange={changeQuestionMode}
            />
            {readingAuthor ? (
              <Row>
                <ActivityIndicator color={c.primary} />
                <Txt variant="caption" style={{ flex: 1 }}>
                  {s.readingAuthorText(readingAuthor.done, readingAuthor.of)}
                </Txt>
              </Row>
            ) : (
              <Txt variant="caption" muted>
                {questionMode === 'matn'
                  ? s.authorMemorizeDone
                  : questionMode === 'points'
                    ? s.keyPointsHint
                    : questionMode === 'marked'
                    ? s.explanationFirstHint
                    : s.explanationAndQuestionsHint}
              </Txt>
            )}
            {aiAvailable() && questionMode !== 'matn' && !readingAuthor ? (
              <Txt variant="caption" muted>
                {s.authorTextOnlyHint(matnBatches(state.range.from, state.range.to, MATN_PAGES).length)}
              </Txt>
            ) : null}
          </Card>

          <Card tone="accent">
            <Row align="flex-start">
              <Icon name="star" color={c.accent} />
              <View style={{ flex: 1, gap: 2 }}>
                <Txt variant="heading">{s.teacherAsk}</Txt>
                <Txt variant="caption" muted>
                  {s.teacherAskHint}
                </Txt>
              </View>
            </Row>
          </Card>

          {file && aiAvailable() && (fixAllBatches().length > 0 || Object.keys(beforeFixQ).length + Object.keys(beforeFixL).length > 0) ? (
            <Row style={{ justifyContent: 'flex-end' }}>
              {Object.keys(beforeFixQ).length + Object.keys(beforeFixL).length > 0 && !fixingAll ? (
                <Button small variant="ghost" icon="arrow-undo-outline" title={s.aiFixUndoAll} onPress={undoAllFixes} />
              ) : fixAllBatches().length > 0 ? (
                <Button
                  small
                  variant="secondary"
                  icon="sparkles-outline"
                  title={s.aiFixAll(fixAllBatches().length)}
                  onPress={fixAllQuestions}
                  loading={!!fixingAll}
                  disabled={fixingQ !== null}
                />
              ) : null}
            </Row>
          ) : null}

          {asked.length > 0 ? (
            <Section title={s.questionsTitle}>
              {fixingAll ? (
                <Txt variant="caption" muted>
                  {s.aiFixingAll(fixingAll.done, fixingAll.of)}
                </Txt>
              ) : Object.keys(beforeFixQ).length > 1 ? (
                <Txt variant="caption" style={{ color: c.primary }}>
                  {s.aiFixedAll}
                </Txt>
              ) : null}
              <View style={{ gap: Spacing.two }}>
                {asked.map((i) => row('question', i, state.questions[i].question, state.questions[i].answer))}
              </View>
            </Section>
          ) : null}

          {toMemorize.length > 0 ? (
            <Section title={s.memorizeTitle}>
              <Txt variant="caption" muted>
                {s.memorizeHint}
              </Txt>
              <View style={{ gap: Spacing.two }}>
                {toMemorize.map((i) => row('question', i, state.questions[i].question, state.questions[i].answer))}
              </View>
            </Section>
          ) : null}

          {state.lessons.length > 0 ? (
            <Section title={s.lessonsTitle}>
              <View style={{ gap: Spacing.two }}>
                {state.lessons.map((l, i) =>
                  l.explain !== undefined
                    ? row('lesson', i, l.text, l.explain ? `${s.explainLabel}: ${l.explain}` : l.title)
                    : row(
                        'lesson',
                        i,
                        l.title,
                        `${questionMode === 'points' ? s.keyPointsCount(l.parts.length) : s.partsCount(l.parts.length)} · ${l.text}`,
                      ),
                )}
              </View>
            </Section>
          ) : null}

          <Button
            icon="checkmark"
            title={`${s.addToSubject} · ${questionMode === 'points' && asked.length + toMemorize.length === 0 ? s.keyPointsCount(chosen) : s.partsCount(chosen)}`}
            onPress={saveOrganized}
            loading={saving}
            disabled={chosen === 0}
          />
          <Button variant="ghost" icon="document-outline" title={s.saveAsPages} onPress={saveAsPages} disabled={saving} />
        </Animated.View>
      ) : null}
      {saveNudgeCard}
    </Screen>
  );
}
