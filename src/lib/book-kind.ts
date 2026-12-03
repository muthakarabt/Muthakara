/**
 * What kind of book a PDF looks like, from its text, to suggest how to organise it (the student
 * can change it). Free: no AI.
 * - 'matn': a commentary that quotes the original author (متن مع شرح)
 * - 'all': a sheet of marked questions and answers (أسئلة وأجوبة)
 * - 'marked': ordinary study text (مادة عادية)
 */
export type BookKind = 'matn' | 'all' | 'marked';

/** Words a commentator uses to quote or name the original author and his own explanation. */
const COMMENTARY =
  /قال\s+(?:المؤلف|المصنف|الشيخ|الماتن|الناظم)|(?:^|\s)قوله\s*[:«(]|رحمه\s+الله|(?:^|\s)(?:الشرح|الشارح|المتن)\s*[:：]/gu;
const Q_LINE = /^\s*(?:[-–•*]\s*)?(?:س|سؤال|السؤال|q|question)\s*(?:\d+|[٠-٩]+)?\s*[:：.)\-–/]/gimu;
const A_LINE = /^\s*(?:[-–•*]\s*)?(?:ج|جواب|الجواب|الإجابة|الاجابة|a|ans|answer)\s*(?:\d+|[٠-٩]+)?\s*[:：.)\-–/]/gimu;

export function suggestBookKind(pages: string[]): BookKind {
  const text = pages.join('\n');
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  if (count(COMMENTARY) >= 2) return 'matn';
  if (Math.min(count(Q_LINE), count(A_LINE)) >= 3) return 'all';
  return 'marked';
}
