/**
 * Turns the text of a whole file (one string per page) into lessons and
 * question cards, without any AI: headings such as "الدرس الثاني" or
 * "Lecture 3" start a new lesson, and lines like "س١: … ج: …" or a line ending
 * in "؟" followed by its answer become question cards.
 */
import { cleanOcrText, splitIntoParts } from './text.ts';

/** `from` and `to`: the first and last of the given pages (from 1) the lesson's text comes from. */
export type Lesson = { title: string; text: string; parts: string[]; from?: number; to?: number };
/** `page`: which of the given pages (from 1) the question starts on. */
export type FoundQuestion = { question: string; answer: string; lesson: string; page: number };
export type Organized = { lessons: Lesson[]; questions: FoundQuestion[] };
/**
 * `questions`: 'all' (default) takes any question line with its answer; 'marked' takes only the
 * pairs the author marked as questions ("س:" / "ج:", "Q:" / "A:"), and leaves every other
 * question inside the explanation, in order: for a book of explanation (شرح، متن) to memorise.
 */
export type OrganizeOptions = { questions?: 'all' | 'marked' };

const HEADING =
  /^\s*(?:ال)?(?:درس|محاضرة|فصل|وحدة|باب|مبحث|موضوع|lecture|chapter|unit|lesson|section|topic)(?:\s|:|$)/i;
const NUMBERED_HEADING = /^\s*(?:\d+|[٠-٩]+)\s*[-.)]\s*\S.{0,50}$/u;
const Q_MARK = /^\s*(?:[-–•*▪◆►◄]\s*)?(?:س|سؤال|السؤال|q|question)\s*(?:\d+|[٠-٩]+)?\s*[:：.)\-–/]\s*/iu;
const A_MARK = /^\s*(?:[-–•*▪◆►◄]\s*)?(?:ج|جواب|الجواب|الإجابة|الاجابة|إجابة|اجابة|a|ans|answer)\s*(?:\d+|[٠-٩]+)?\s*[:：.)\-–/]\s*/iu;
const LIST_NUMBER = /^\s*(?:\d+|[٠-٩]+)\s*[-.)]\s*/u;

function isHeading(line: string): boolean {
  const t = line.trim();
  if (!t || [...t].length > 70 || /[؟?]$/.test(t)) return false;
  return HEADING.test(t);
}

/** A short numbered line without a full stop also reads as a heading ("3- المرونة"). */
function isSoftHeading(line: string, next: string | undefined): boolean {
  const t = line.trim();
  return NUMBERED_HEADING.test(t) && !/[.،,؛:؟?]$/.test(t) && [...t].length <= 50 && !!next && [...next.trim()].length > 60;
}

function isQuestionLine(line: string): boolean {
  const t = line.trim();
  if (Q_MARK.test(t)) return true;
  // "1- ما هو قانون الطلب؟" or a plain line ending in a question mark.
  return /[؟?]\s*$/.test(t) && [...t].length <= 220 && [...t].length >= 6;
}

/**
 * Text from a PDF's own text layer can carry Arabic presentation forms, direction marks and
 * tatweel ("سـؤال"), which hide marks like "سؤال:" and "الجواب:" from the patterns above.
 */
function normalizeLine(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u0640]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** An unmarked, unnumbered question line: a follow-up, not a new question of a list. */
const isFollowUp = (line: string) =>
  !!line && isQuestionLine(line) && !Q_MARK.test(line) && !A_MARK.test(line) && !LIST_NUMBER.test(line) && !isHeading(line);

/** The lesson so far ends mid-sentence (or at a question waiting for its answer), so the next page continues it. */
function runsOn(lines: string[]): boolean {
  const last = [...lines].reverse().find((l) => l.trim());
  return !!last && !/[.!»"]\s*$/u.test(last);
}

const strip = (line: string, mark: RegExp) => line.replace(mark, '').trim();

/** A line that starts a question on its own ("ما هو…", "هل…", "What is…"), so nothing before it belongs to it. */
const QUESTION_START =
  /^\s*(?:(?:\d+|[٠-٩]+)\s*[-.)]\s*)?(?:[وف]?(?:ما|ماذا|لماذا|لم|هل|أ?كيف|متى|أين|اين|من|كم|أي|اي|علل|عرف|عرّف|اذكر|بين|بيّن|وضح|وضّح|قارن)|what|why|how|when|where|who|which|is|are|do|does|can|define|explain|list|name)(?=\s)/iu;
/** Ends a sentence, so the next line starts something new. */
const SENTENCE_END = /[.!؟?:：»"]\s*$/u;
/** At most this many earlier lines are pulled into a question that wraps over lines. */
const MAX_LEAD_LINES = 3;

export function organize(pages: string[], pageLabel: (n: number) => string, options: OrganizeOptions = {}): Organized {
  const onlyMarked = options.questions === 'marked';
  const lessons: { title: string; lines: string[]; from: number; to: number }[] = [];
  const questions: FoundQuestion[] = [];
  let foundHeading = false;

  // Lines tagged with the page they came from.
  const lines: { text: string; page: number }[] = [];
  pages.forEach((p, i) => {
    for (const raw of p.split('\n')) lines.push({ text: normalizeLine(raw), page: i + 1 });
  });

  type Draft = { title: string; lines: string[]; from: number; to: number };
  let current: Draft | null = null;
  let currentPage = 0;
  const startLesson = (title: string, page: number): Draft => {
    const l: Draft = { title, lines: [], from: page, to: page };
    lessons.push(l);
    return l;
  };

  for (let i = 0; i < lines.length; i++) {
    const { text, page } = lines[i];
    if (!text) {
      current?.lines.push('');
      continue;
    }
    const next = lines.slice(i + 1).find((l) => l.text)?.text;

    if (isHeading(text) || (foundHeading && isSoftHeading(text, next))) {
      foundHeading = true;
      current = startLesson(text.replace(/[:：]\s*$/, ''), page);
      currentPage = page;
      continue;
    }
    // Without headings, each page is its own lesson, unless the page before stopped mid-sentence:
    // the sheikh's words run on over the page, so they stay in one lesson.
    if (!foundHeading && page !== currentPage && current && runsOn(current.lines)) currentPage = page;
    if (!foundHeading && page !== currentPage) {
      current = startLesson(pageLabel(page), page);
      currentPage = page;
    }
    current ??= startLesson(pageLabel(page), page);
    // Only a line of text moves the lesson's last page: a heading that opens the next lesson
    // on a new page must not stretch the lesson before it onto that page.
    current.to = page;

    if (isQuestionLine(text) && !A_MARK.test(text) && (!onlyMarked || Q_MARK.test(text))) {
      // Collect the rest of the question (when marked "س:" it may run over lines), then its answer.
      let question = strip(strip(text, Q_MARK), LIST_NUMBER);
      // A question that wraps over lines in the book ends in "؟" only on its last line: take the
      // lines just before it in the same paragraph too, so the question is not cut in half.
      let lead = 0;
      if (!Q_MARK.test(text) && !QUESTION_START.test(cleanOcrText(text))) {
        const ls = current.lines;
        while (lead < MAX_LEAD_LINES && lead < ls.length) {
          const prev = ls[ls.length - 1 - lead];
          // A short line (a title such as "أسئلة") is not the start of a sentence that runs on.
          const short = prev.split(/\s+/).filter(Boolean).length < 4;
          if (!prev || short || SENTENCE_END.test(prev) || isQuestionLine(prev)) break;
          lead++;
          if (QUESTION_START.test(prev) || Q_MARK.test(prev)) break;
        }
      }
      const leadLines = lead ? current.lines.slice(current.lines.length - lead) : [];
      if (leadLines.length) question = [...leadLines.map((l) => strip(strip(l, Q_MARK), LIST_NUMBER)), question].join(' ');
      let j = i + 1;
      if (Q_MARK.test(text) && !/[؟?]\s*$/.test(text)) {
        while (j < lines.length && lines[j].text && !A_MARK.test(lines[j].text) && !/[؟?]\s*$/.test(question)) {
          question += ' ' + lines[j].text;
          j++;
        }
      }
      // A follow-up asked straight after ("ألا يخرج من الملة يا شيخ؟") belongs to the same question
      // and shares its answer: it is not the answer itself, and not a second card with the same answer.
      while (j < lines.length && isFollowUp(lines[j].text)) {
        question += ' ' + lines[j].text;
        j++;
      }
      while (j < lines.length && !lines[j].text) j++;
      const answer: string[] = [];
      for (; j < lines.length; j++) {
        const t = lines[j].text;
        if (!t) {
          if (answer.length) break;
          continue;
        }
        if (isHeading(t) || (Q_MARK.test(t) && !A_MARK.test(t)) || (answer.length && isQuestionLine(t))) break;
        answer.push(answer.length === 0 ? strip(t, A_MARK) : t);
      }
      // Drop OCR's stray symbols (#, ©, …) from both, the same way lessons are cleaned.
      const a = cleanOcrText(answer.join(' ')).replace(/\s+/g, ' ').trim();
      question = cleanOcrText(question).replace(/\s+/g, ' ').trim();
      if (question && a) {
        if (lead) current.lines.splice(current.lines.length - lead, lead);
        questions.push({ question, answer: a, lesson: current.title, page });
        i = j - 1;
        continue;
      }
    }
    current.lines.push(text);
  }

  const out: Lesson[] = [];
  for (const l of lessons) {
    // Keep paragraph breaks (blank lines), join wrapped lines.
    const text = cleanOcrText(l.lines.join('\n').replace(/\n{3,}/g, '\n\n'));
    if (text.replace(/\s/g, '').length < 20) continue;
    out.push({ title: l.title, text, parts: splitIntoParts(text), from: l.from, to: l.to });
  }
  return { lessons: out, questions };
}
