/**
 * Reads Arabic and English text from a page photo in the browser using
 * Tesseract. The engine, language files and the shared preparation step
 * (public/ocr-pipeline.js) are served from this site, so nothing is sent to
 * any outside server.
 */
import type { ReactNode } from 'react';

import type { PdfRange } from '@/lib/pdf-range';

/** `from` is the number of the first page in `pages`. */
export type PdfText = { pages: string[]; total: number; from: number };
export type PdfProgress = (done: number, page: number) => void;

type Pipeline = {
  recognize: (src: string, onProgress?: (p: number) => void) => Promise<string>;
  readPdf: (src: string, onProgress?: PdfProgress, range?: PdfRange) => Promise<PdfText>;
  pdfPageImage: (src: string, page: number) => Promise<string>;
};

export type OcrStatus = 'loading' | 'ready' | 'failed';

let pipelinePromise: Promise<Pipeline> | null = null;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = false;
    el.onload = () => resolve();
    el.onerror = () => reject(new Error('Could not load ' + src));
    document.head.appendChild(el);
  });
}

function getPipeline(): Promise<Pipeline> {
  const w = window as unknown as { MuthakaraOCR?: Pipeline; Tesseract?: unknown };
  pipelinePromise ??= (async () => {
    if (!w.Tesseract) await loadScript('/ocr/tesseract.min.js');
    if (!w.MuthakaraOCR) await loadScript('/ocr-pipeline.js');
    if (!w.MuthakaraOCR) throw new Error('OCR pipeline missing');
    return w.MuthakaraOCR;
  })().catch((e) => {
    pipelinePromise = null; // allow a retry later
    throw e;
  });
  return pipelinePromise;
}

/** Returns the recognised text; `onProgress` gets 0..1 while the page is read. */
async function recognize(uri: string, onProgress?: (p: number) => void): Promise<string> {
  const pipeline = await getPipeline();
  return pipeline.recognize(uri, onProgress);
}

/** Reads the text of some pages of a PDF (scanned pages are read like photos). */
async function readPdf(uri: string, onProgress?: PdfProgress, range?: PdfRange): Promise<PdfText> {
  const pipeline = await getPipeline();
  const r = await pipeline.readPdf(uri, onProgress, range);
  return { pages: r.pages, total: r.total, from: r.from ?? range?.from ?? 1 };
}

/** One page of the PDF as a JPEG data: URL, for reading it with the AI. */
async function pageImage(uri: string, page: number): Promise<string> {
  const pipeline = await getPipeline();
  return pipeline.pdfPageImage(uri, page);
}

/** How many pages the PDF has, without reading them. */
async function pageCount(uri: string): Promise<number> {
  return (await readPdf(uri, undefined, { from: 1, to: 0 })).total;
}

/** Same shape as the phone version; on the web nothing extra needs rendering. */
export function useOcr(): {
  status: OcrStatus;
  recognize: (uri: string, onProgress?: (p: number) => void) => Promise<string>;
  readPdf: (uri: string, onProgress?: PdfProgress, range?: PdfRange) => Promise<PdfText>;
  pageCount: (uri: string) => Promise<number>;
  pageImage: (uri: string, page: number) => Promise<string>;
  element: ReactNode;
} {
  return { status: 'ready', recognize, readPdf, pageCount, pageImage, element: null };
}
