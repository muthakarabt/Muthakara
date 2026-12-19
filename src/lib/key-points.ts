/**
 * The important points of a page, for any kind of book: instead of saving the whole page to
 * memorise, only the sentences that carry the lesson are kept, each as its own point. Free and on
 * the device: no AI, nothing is sent anywhere.
 *
 * A point is always a sentence copied from the page as it is (only spaces and leading bullet
 * marks are tidied), never a summary in other words, so nothing is invented.
 *
 * What counts as important: counted points ("1- …", "أولاً: …"), definitions ("… هو …",
 * "يُعرّف …", "is defined as"), rules and lists (شروط، أركان، أنواع، أسباب، يجب، لا يجوز…),
 * the sentence that opens a list ("أقسامه ثلاثة:"), and numbers and dates. When a page has none
 * of these (a plain story or explanation), the first sentence of each paragraph is kept.
 *
 * Shared by the app and the tests: no imports from React Native.
 */
import { splitPoints } from './points.ts';

/** At most this many points from one page of the book. */
export const POINTS_PER_PAGE = 6;

/** Behind a flag while it is new: EXPO_PUBLIC_PDF_KEY_POINTS=1 (on in Netlify deploy previews). */
export function keyPointsEnabled(): boolean {
  return process.env.EXPO_PUBLIC_PDF_KEY_POINTS === '1';
}

const DIGITS = '[0-9٠-٩]{1,3}';
const ORDINALS =
  'أولاً|أولا|ثانياً|ثانيا|ثالثاً|ثالثا|رابعاً|رابعا|خامساً|خامسا|سادساً|سادسا|سابعاً|سابعا|ثامناً|ثامنا|تاسعاً|تاسعا|عاشراً|عاشرا|' +
  'الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة|' +
  'الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر|first|second|third|fourth|fifth|finally';

/** A counted point: "1- ", "(2) ", "3) ", "أولاً:", "First,". */
const COUNTED = new RegExp(`^(?:\\(?${DIGITS}\\s*[-–).]\\s|\\(${DIGITS}\\)\\s|(?:${ORDINALS})\\s*[:：,،])`, 'iu');
/** A bullet mark at the start of a line. */
const BULLET = /^[-–•*▪◆►✓✔]\s+/u;

/** A definition: what a thing is. */
const DEFINITION =
  /(?:^|\s)(?:هو|هي|هما|هم)\s|(?:^|\s)(?:يُ?عرّ?َ?ف|تعريف|تعريفه|تعريفها|يقصد\s+ب|المقصود\s+ب|عبارة\s+عن|يسمى|يُسمّى|تسمى|معناه|معناها)|\b(?:is|are)\s+(?:defined|called|known)\b|\b(?:refers?\s+to|means|is\s+the|are\s+the)\b/iu;
/** Words that mark a rule, a list or the core of a lesson. */
const KEY_WORDS =
  /(?:^|[\s(«"])(?:و|ف|ب|ل|ال)?(?:أهم|أهمية|اهم|اهمية|شروط|شرط|أركان|ركن|أنواع|انواع|أقسام|اقسام|خصائص|مميزات|صفات|فوائد|أسباب|اسباب|نتائج|عوامل|مراحل|خطوات|وظائف|أهداف|القاعدة|قاعدة|الحكم|حكم|الخلاصة|خلاصة|الفرق|يجب|واجب|لا\s+يجوز|يجوز|يشترط|يُشترط|يلزم|ينقسم|تنقسم|يتكون|تتكون|يتألف|ملاحظة|تنبيه|مهم|ضروري|قانون|نظرية|مبدأ|ينص|تنص|يؤدي|تؤدي)(?=$|[\s:：،,.؛)»"])|\b(?:important|key|main|must|should|rule|law|principle|types?|kinds?|causes?|effects?|advantages?|disadvantages?|steps?|stages?|functions?|consists?|includes?|note|remember|therefore|conclusion)\b/iu;
/** Words that mark talk around the lesson, not the lesson: a reference back, an aside. */
const FILLER =
  /^(?:كما\s+(?:ذكرنا|سبق|تقدم|قلنا)|انظر|راجع|وقد\s+سبق|سبق\s+(?:أن|ان)|وسيأتي|سيأتي|ونكمل|نكمل|ننتقل|قبل\s+(?:أن|ان)\s+نبدأ|في\s+هذا\s+الدرس|as\s+(?:we|mentioned)|see\s+(?:page|chapter)|in\s+this\s+(?:lesson|chapter))/iu;
/** A page number, a header or a footer line on its own. */
const PAGE_MARK = /^(?:(?:ص|صفحة|page|p\.)\s*)?[0-9٠-٩]{1,4}$/iu;

/** Ends a sentence: a full stop, question mark, semicolon or exclamation mark followed by a space. */
const SENTENCE_BREAK = /(?<=[.!?؟؛;])\s+/u;

const wordCount = (t: string) => t.split(/\s+/).filter(Boolean).length;
/** The same sentence, ignoring marks and spaces, so it is not kept twice. */
const sameKey = (t: string) =>
  t
    .normalize('NFKC')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');

type Candidate = { text: string; score: number; order: number; first: boolean; counted: boolean };

/** How important one sentence looks; 0 or less: not a point. */
function scoreOf(text: string, counted: boolean): number {
  const n = wordCount(text);
  const opensList = /[:：]$/.test(text);
  if (PAGE_MARK.test(text) || n < (counted || opensList ? 2 : 4)) return -10;
  // The number of a counted point is not a number of the lesson.
  const body = counted ? text.replace(COUNTED, '') : text;
  let score = 0;
  if (counted) score += 3;
  if (DEFINITION.test(text)) score += 3;
  if (KEY_WORDS.test(text)) score += 2;
  // The sentence that opens a list: "أقسام الكلمة ثلاثة:".
  if (opensList && n <= 20) score += 2;
  if (/%|٪/.test(body)) score += 2;
  else if (/[0-9٠-٩]/.test(body)) score += 1;
  if (FILLER.test(text)) score -= 3;
  if (n > 45) score -= 1;
  return score;
}

/** The sentences of a text, each marked when it is a counted point or opens its paragraph. */
function candidatesOf(text: string): Candidate[] {
  const out: Candidate[] = [];
  const paragraphs = splitPoints(text)
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const para of paragraphs) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    let first = true;
    for (const line of lines) {
      const counted = COUNTED.test(line) || BULLET.test(line);
      // A counted point stays whole, even over several sentences: it is one point of the list.
      const pieces = counted ? [line] : line.split(SENTENCE_BREAK);
      for (const raw of pieces) {
        const piece = raw.replace(BULLET, '').replace(/\s+/g, ' ').trim();
        if (!piece) continue;
        out.push({ text: piece, score: scoreOf(piece, counted), order: out.length, first, counted });
        first = false;
      }
    }
  }
  return out;
}

/** A list longer than this many words goes on over more than one point, each with the opening line. */
export const LIST_WORDS = 60;

/**
 * A list stays whole: the sentence that opens it ("شروط الصلاة تسعة:") and all its counted
 * points become one point, one item to a line, so "1- الإسلام." is never studied without knowing
 * what it is a condition of, and no item of the list is dropped. A long list goes on over a few
 * points, each starting with the same opening line.
 */
function joinLists(all: Candidate[]): Candidate[] {
  const out: Candidate[] = [];
  let opener = '';
  for (const c of all) {
    const last = out[out.length - 1];
    const inList = !!last && (last.counted || /[:：]$/.test(last.text));
    if (c.counted && last && inList) {
      if (!last.counted) opener = last.text;
      if (wordCount(last.text) + wordCount(c.text) <= LIST_WORDS) {
        last.text += '\n' + c.text;
        last.score = Math.max(last.score, c.score) + 1;
        last.counted = true;
        continue;
      }
      out.push({ ...c, text: opener ? `${opener}\n${c.text}` : c.text, score: c.score + 1 });
      continue;
    }
    if (!c.counted) opener = '';
    out.push({ ...c });
  }
  return out;
}

/**
 * The important points of `text`, in the order they appear in it: at most `max`, besides the
 * lists, which are never cut. Every point
 * is a sentence of the text itself (a list is one point, whole). [] only when the text has
 * nothing that reads as a sentence.
 */
export function keyPoints(text: string, max: number = POINTS_PER_PAGE): string[] {
  const all = joinLists(candidatesOf(text));
  const seen = new Set<string>();
  const unique = all.filter((c) => {
    const key = sameKey(c.text);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  let picked = unique.filter((c) => c.score >= 2);
  // No sentence stands out (a plain explanation): the opening sentence of each paragraph.
  if (picked.length === 0) picked = unique.filter((c) => c.first && c.score > -10);
  if (picked.length === 0) picked = unique.filter((c) => c.score > -10).slice(0, 1);
  if (picked.length > max) {
    // Lists are always kept whole; the strongest of the other sentences fill the rest, earlier
    // first when equal, then all back in the page's order.
    const lists = picked.filter((c) => c.counted);
    const rest = picked
      .filter((c) => !c.counted)
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, Math.max(0, max - lists.length));
    picked = [...lists, ...rest].sort((a, b) => a.order - b.order);
  }
  return picked.map((c) => c.text);
}

/** At most this many points for a lesson that spans `pages` pages of the book. */
export const pointsFor = (pages: number) => POINTS_PER_PAGE * Math.max(1, pages);
