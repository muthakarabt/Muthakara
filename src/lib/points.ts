/**
 * Counted points (three doubts, five conditions…) laid out one to a line, so each one can be
 * memorised on its own: a point that starts inside a paragraph ("… 2- …", "… ثانياً: …",
 * "… الثانية: …") moves to a new line, with an empty line between points. Only line breaks
 * change, never a word.
 */

const DIGITS = '[0-9٠-٩]{1,2}';
const ORDINALS =
  'أولاً|أولا|ثانياً|ثانيا|ثالثاً|ثالثا|رابعاً|رابعا|خامساً|خامسا|سادساً|سادسا|سابعاً|سابعا|ثامناً|ثامنا|تاسعاً|تاسعا|عاشراً|عاشرا|' +
  'الأولى|الثانية|الثالثة|الرابعة|الخامسة|السادسة|السابعة|الثامنة|التاسعة|العاشرة|' +
  'الأول|الثاني|الثالث|الرابع|الخامس|السادس|السابع|الثامن|التاسع|العاشر';

/** Where a point starts: a number with a dash or bracket ("2- ", "(3) "), or an ordinal with a colon ("ثانياً:"). */
const POINT = new RegExp(`^(?:\\(?${DIGITS}\\s*[-–)]\\s|\\(${DIGITS}\\)\\s|(?:${ORDINALS})\\s*[:：])`, 'u');
const INLINE = new RegExp(`[ \\t]+(?=\\(?${DIGITS}\\s*[-–)]\\s|\\(${DIGITS}\\)\\s|(?:${ORDINALS})\\s*[:：])`, 'gu');

/** The text with each counted point on its own line and an empty line between points. */
export function splitPoints(text: string): string {
  // Lines, with points that start inside a line split off; '' marks a paragraph break.
  const pieces = text
    .trim()
    .split('\n')
    .flatMap((l) => l.replace(INLINE, '\n').split('\n'))
    .map((l) => l.trim());
  // Only when the text holds at least two points: one "الأول:" in a sentence is not a list.
  if (pieces.filter((l) => POINT.test(l)).length < 2) return text.trim();
  let out = '';
  let gap = '';
  for (const piece of pieces) {
    if (!piece) {
      gap = '\n\n';
      continue;
    }
    if (out) out += POINT.test(piece) ? '\n\n' : gap || '\n';
    out += piece;
    gap = '';
  }
  return out;
}

const LABELS = 'الدليل|الأدلة|الفكرة|التعريف|الشاهد|Evidence|Idea|Definition|First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth|Tenth';
const HEADING = /^(?:المطلب|المبحث|الفصل|الباب|التمهيد|المسألة|الفرع)(?=[\s:：]|$)/u;
/** A bold lead at the start of a line: a label or ordinal with its colon ("الدليل:", "ثانياً:") or a number ("2- "). */
const LEAD = new RegExp(`^(?:(?:${LABELS}|${ORDINALS})\\s*[:：]|\\(?${DIGITS}\\s*[-–)])`, 'u');

/** The text in pieces, with headings, labels and point numbers marked bold, for display. */
export function emphasis(text: string): { text: string; bold: boolean }[] {
  const out: { text: string; bold: boolean }[] = [];
  text.split('\n').forEach((line, i) => {
    if (i > 0) out.push({ text: '\n', bold: false });
    if (HEADING.test(line.trim())) {
      out.push({ text: line, bold: true });
      return;
    }
    const lead = line.match(LEAD);
    if (lead) {
      out.push({ text: lead[0], bold: true });
      if (line.length > lead[0].length) out.push({ text: line.slice(lead[0].length), bold: false });
    } else if (line) out.push({ text: line, bold: false });
  });
  return out;
}
