/**
 * Arabic voices a student can pick for reading aloud (Settings). The app sends the key only;
 * the server maps it to an Azure neural voice, so a request can't ask for anything else.
 */
export const ARABIC_VOICES = {
  hamdan: { lang: 'ar-AE', name: 'ar-AE-HamdanNeural' },
  fatima: { lang: 'ar-AE', name: 'ar-AE-FatimaNeural' },
  hamed: { lang: 'ar-SA', name: 'ar-SA-HamedNeural' },
  zariyah: { lang: 'ar-SA', name: 'ar-SA-ZariyahNeural' },
} as const;

export type ArabicVoice = keyof typeof ARABIC_VOICES;

/** The Azure voice for a request: the picked one when it is known, else the site's default. */
export function arabicVoice(picked: unknown, fallback = 'ar-AE-HamdanNeural'): { lang: string; name: string } {
  if (typeof picked === 'string' && Object.hasOwn(ARABIC_VOICES, picked)) return ARABIC_VOICES[picked as ArabicVoice];
  return { lang: fallback.slice(0, 5), name: fallback };
}
