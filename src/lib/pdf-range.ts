/** A whole PDF is read at most this many pages at a time: long books are read in parts. */
export const MAX_PDF_PAGES = 20;

/** Pages to read, counted from 1 and both included. `to: 0` only counts the pages. */
export type PdfRange = { from: number; to: number };

export type RangeCheck = { ok: true; range: PdfRange } | { ok: false; reason: 'invalid' | 'too-many' };

/** The pages read without asking: the whole file when it is short, else the first part. */
export function defaultRange(total: number): PdfRange {
  return { from: 1, to: Math.max(1, Math.min(total, MAX_PDF_PAGES)) };
}

/** Checks the pages the student typed ("from" and "to") against the file. */
export function checkRange(fromText: string, toText: string, total: number): RangeCheck {
  const from = Number(toAscii(fromText).trim());
  const to = Number(toAscii(toText).trim());
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 1 || to < from || to > total) {
    return { ok: false, reason: 'invalid' };
  }
  if (to - from + 1 > MAX_PDF_PAGES) return { ok: false, reason: 'too-many' };
  return { ok: true, range: { from, to } };
}

/** Arabic-Indic digits (٠-٩ and ۰-۹) to 0-9, so a number typed on an Arabic keyboard works. */
function toAscii(s: string): string {
  return s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0));
}
