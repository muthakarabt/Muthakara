/**
 * "The important points" of book pages: instead of memorising whole pages, the AI looks at the
 * page photos (so it sees what is bold, underlined or highlighted) and keeps, for each heading
 * (المطلب، المبحث…), only what a student memorises: the key idea in a few words when it is
 * needed, the evidence (Quran, hadith) with its reference, and the counted points.
 *
 * Shared by the app and the Claude function (netlify/functions/claude.mts): no imports.
 */

/** Page photos per request: two keep each call well inside the function time limit. */
export const POINTS_PAGES = 2;

export type KeySection = {
  /** The heading as printed, e.g. "المطلب الأول: الدين الإسلامي". */
  title: string;
  /** The key idea in a few words, only when the heading alone is not enough; '' otherwise. */
  idea: string;
  /** Each proof as printed, with its reference, e.g. "﴿…﴾ [المائدة: 3]". */
  evidence: string[];
  /** The counted or stressed points, each as printed, without its number. */
  points: string[];
};

export type KeyLabels = { idea: string; evidence: string; evidences: string; ordinals: string[] };

const str = (v: unknown) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim() : '');
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

/** The sections from the reply, in order; a section with nothing to memorise is dropped. */
export function readKeyPointsReply(data: unknown): KeySection[] {
  const sections = (data as { sections?: unknown } | null)?.sections;
  if (!Array.isArray(sections)) return [];
  return sections
    .map((x) => ({ title: str(x?.title), idea: str(x?.idea), evidence: list(x?.evidence), points: list(x?.points) }))
    .filter((x) => x.title && (x.idea || x.evidence.length || x.points.length));
}

/**
 * One section as the text that is saved and memorised: the idea, the evidence and the points,
 * each on its own line with a label ("الدليل:", "أولاً:") that the app shows in bold.
 * The heading is saved apart, as the card's question.
 */
export function sectionText(x: KeySection, labels: KeyLabels): string {
  const lines: string[] = [];
  if (x.idea) lines.push(`${labels.idea}: ${x.idea}`);
  if (x.evidence.length === 1) lines.push(`${labels.evidence}: ${x.evidence[0]}`);
  else if (x.evidence.length > 1) {
    lines.push(`${labels.evidences}:`);
    x.evidence.forEach((e, i) => lines.push(`${i + 1}- ${e}`));
  }
  x.points.forEach((p, i) => lines.push(`${labels.ordinals[i] ? `${labels.ordinals[i]}:` : `${i + 1}-`} ${p}`));
  return lines.join('\n\n');
}

/** How much of the sections already read goes with the next pages, so a heading that runs on is continued. */
export const POINTS_CONTEXT_CHARS = 1500;

/** The last section read so far, to send with the next pages. */
export function pointsContext(sections: KeySection[], labels: KeyLabels, max = POINTS_CONTEXT_CHARS): string {
  const last = sections[sections.length - 1];
  if (!last) return '';
  const all = `${last.title}\n${sectionText(last, labels)}`;
  return all.length > max ? all.slice(all.length - max) : all;
}

/**
 * Joins a section that continues the one before it (same heading, across a page break) to it,
 * so one heading is one card.
 */
export function mergeSections(before: KeySection[], next: KeySection[]): KeySection[] {
  const out = before.map((x) => ({ ...x, evidence: [...x.evidence], points: [...x.points] }));
  for (const x of next) {
    const last = out[out.length - 1];
    if (last && last.title === x.title) {
      if (!last.idea) last.idea = x.idea;
      last.evidence.push(...x.evidence.filter((e) => !last.evidence.includes(e)));
      last.points.push(...x.points.filter((p) => !last.points.includes(p)));
    } else out.push({ ...x, evidence: [...x.evidence], points: [...x.points] });
  }
  return out;
}
