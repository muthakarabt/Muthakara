/**
 * Reads text from page photos, best option first:
 *   1. the app's built-in AI (Claude through the app's server, which holds the key), unless turned off;
 *   2. the free on-device OCR, which is also the fallback whenever 1 fails
 *      (signed out, no internet, allowance used up).
 */
import { useCallback } from 'react';

import { useApp } from '@/lib/app-context';
import { cloudRead } from '@/lib/cloud-ai';
import { toImageData } from '@/lib/image-data';
import { useOcr } from '@/lib/ocr';

export function useReader() {
  const { settings } = useApp();
  const ocr = useOcr();
  const { aiCloud, deviceId } = settings;
  const smart = aiCloud;
  const { recognize: ocrRecognize } = ocr;

  const recognize = useCallback(
    async (uri: string, onProgress?: (p: number) => void): Promise<string> => {
      if (!smart) return ocrRecognize(uri, onProgress);
      try {
        onProgress?.(0.15);
        const image = await toImageData(uri);
        const text = await cloudRead(deviceId, image);
        onProgress?.(1);
        return text;
      } catch {
        return ocrRecognize(uri, onProgress);
      }
    },
    [smart, deviceId, ocrRecognize],
  );

  return {
    // The AI needs no engine to load first (OCR keeps loading in the background as the fallback).
    status: smart ? ('ready' as const) : ocr.status,
    recognize,
    readPdf: ocr.readPdf,
    element: ocr.element,
    usingClaude: smart,
  };
}
