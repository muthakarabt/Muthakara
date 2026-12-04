/**
 * A long PDF is studied in parts of MAX_PDF_PAGES pages (1-20, 21-40, ...). The device
 * remembers which pages of each file were already saved into a subject, so the next time
 * the student picks the same file, the parts done carry a ✓ and the next one is offered.
 *
 * Kept on this device only (settings rows under `pdfParts:`; not synced).
 * No path aliases here: the tests load this file straight into Node.
 */
import { MAX_PDF_PAGES, type PdfRange } from './pdf-range.ts';

export type PdfPart = PdfRange & { done: boolean };

/** The file's parts, each marked done when every one of its pages was saved before. */
export function pdfParts(total: number, saved: PdfRange[], size = MAX_PDF_PAGES): PdfPart[] {
  const parts: PdfPart[] = [];
  for (let from = 1; from <= total; from += size) {
    const to = Math.min(total, from + size - 1);
    parts.push({ from, to, done: covered(from, to, saved) });
  }
  return parts;
}

/** The first part not done yet, or null when the whole file is done. */
export function nextPart(parts: PdfPart[]): PdfPart | null {
  return parts.find((p) => !p.done) ?? null;
}

function covered(from: number, to: number, saved: PdfRange[]): boolean {
  for (let page = from; page <= to; page++) {
    if (!saved.some((r) => r.from <= page && page <= r.to)) return false;
  }
  return true;
}

/** The settings key for one file in one subject: its name and page count tell files apart. */
export function partsKey(subjectId: number, name: string, total: number): string {
  return `pdfParts:${subjectId}:${total}:${name.trim().toLowerCase()}`;
}

/** Reads the saved ranges from the stored text; anything unreadable counts as nothing saved. */
export function readSaved(text: string | null | undefined): PdfRange[] {
  try {
    const list: unknown = JSON.parse(text ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.filter(
      (r): r is PdfRange => !!r && Number.isInteger(r.from) && Number.isInteger(r.to) && r.from >= 1 && r.to >= r.from,
    );
  } catch {
    return [];
  }
}

/** Adds a range to the saved list (kept short: at most 200 entries). */
export function addSaved(saved: PdfRange[], range: PdfRange): PdfRange[] {
  return [...saved.filter((r) => !(r.from === range.from && r.to === range.to)), range].slice(-200);
}
