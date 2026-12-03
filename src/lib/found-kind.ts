/**
 * Where a question-and-answer pair found in a book goes. The app never writes its own
 * questions: a pair the author printed as a real question stays a question card, and a
 * passage of the author's explanation (even one phrased as a question with its answer,
 * such as a dialogue "فإن قال… فلابد أن يقول…") goes to memorisation in his own words.
 * When it is not clear, the student is asked.
 *
 * Shared by the app and the Claude function (netlify/functions/claude.mts): no imports.
 */
export type FoundKind = 'question' | 'memorize' | 'unsure';
export const FOUND_KINDS: readonly FoundKind[] = ['question', 'memorize', 'unsure'];

type Pair = { question: string; answer: string };
export type FixedPair = Pair & { kind: FoundKind; warning: string };

/** A warning is one or two short sentences; anything longer is cut. */
const MAX_WARNING = 300;

/**
 * Without AI: an answer that asks questions of its own is the author reasoning with the
 * reader, not the answer to one question, so the student is asked where it goes.
 */
export function guessKind(pair: Pair): FoundKind {
  return /[؟?]/.test(pair.answer) ? 'unsure' : 'question';
}

/**
 * Reads the "fixqa" reply: for each pair sent, in order, its text copied from the page, its
 * kind and a warning when the question is unclear on its own. A missing or broken item keeps
 * the original pair as a question, so nothing is lost or moved by mistake.
 */
export function readFixQaReply(sent: Pair[], reply: unknown[]): FixedPair[] {
  return sent.map((orig, i) => {
    const r = (reply[i] ?? {}) as Record<string, unknown>;
    const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    const kind = FOUND_KINDS.includes(r.kind as FoundKind) ? (r.kind as FoundKind) : 'question';
    return {
      question: text(r.question) || orig.question,
      answer: text(r.answer) || orig.answer,
      kind,
      // A passage to memorise is not asked as a question, so a warning about its question does not apply.
      warning: kind === 'memorize' ? '' : text(r.warning).slice(0, MAX_WARNING),
    };
  });
}

/** Applies an AI fix to a found pair; a kind the student already chose is kept. */
export function applyFix<T extends Pair & { kind: FoundKind; warning?: string; decided?: boolean }>(
  item: T,
  fixed: FixedPair,
): T {
  const kind = item.decided ? item.kind : fixed.kind;
  return { ...item, question: fixed.question, answer: fixed.answer, kind, warning: kind === 'memorize' ? '' : fixed.warning };
}

/** The passage to memorise: the author's words as printed, the question line then its answer. */
export function memorizeText(pair: Pair): string {
  return [pair.question, pair.answer].filter((t) => t.trim()).join('\n');
}
