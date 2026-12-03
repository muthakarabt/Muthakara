import * as Speech from 'expo-speech';
import { Platform } from 'react-native';

import { cloudVoiceAvailable, playCloud, stopCloud } from '@/lib/cloud-voice';
import { detectLanguage } from '@/lib/text';

type Voice = Speech.Voice;

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([p, new Promise<T>((resolve) => setTimeout(() => resolve(fallback), ms))]);
}

let cachedVoices: Voice[] | null = null;

/** Browsers fill the voice list a moment after the page loads, so ask a few times. */
async function loadVoices(): Promise<Voice[]> {
  if (cachedVoices?.length) return cachedVoices;
  for (let i = 0; i < 4; i++) {
    const voices = await withTimeout(Speech.getAvailableVoicesAsync().catch(() => []), 1500, [] as Voice[]);
    if (voices.length) {
      cachedVoices = voices;
      return voices;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  return [];
}

/** Stands for the natural cloud voice when the device itself has no voice for the language. */
const cloudOnly = (lang: 'ar' | 'en'): Voice => ({
  identifier: '',
  name: 'cloud',
  language: lang === 'ar' ? 'ar-SA' : 'en-US',
  quality: Speech.VoiceQuality.Enhanced,
});

/**
 * The best installed voice for the language, or null when there is no way to read aloud.
 * On the web the natural cloud voice is tried first anyway (see readAloud); this voice is the fallback.
 */
export async function findVoice(lang: 'ar' | 'en'): Promise<Voice | null> {
  // Don't wait for the device's voice list (it can take seconds) when the cloud voice will read.
  if (cloudVoiceAvailable()) return cloudOnly(lang);
  return deviceVoice(lang);
}

async function deviceVoice(lang: 'ar' | 'en'): Promise<Voice | null> {
  const all = await loadVoices();
  // Some phone browsers (Chrome and Edge on iPhone) can speak but list no voices at all.
  // Then let the browser pick its own voice for the language instead of giving up.
  if (!all.length && Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    return { identifier: '', name: '', language: lang === 'ar' ? 'ar-SA' : 'en-US', quality: Speech.VoiceQuality.Default };
  }
  const voices = all.filter((v) => v.language?.toLowerCase().replace('_', '-').startsWith(lang));
  if (!voices.length) return null;
  const score = (v: Voice) =>
    (v.quality === Speech.VoiceQuality.Enhanced ? 4 : 0) +
    (/natural|neural|online|premium|enhanced/i.test(v.name) ? 3 : 0) +
    (lang === 'ar' && /sa/i.test(v.language) ? 1 : 0) +
    (lang === 'en' && /us|gb/i.test(v.language) ? 1 : 0);
  return [...voices].sort((a, b) => score(b) - score(a))[0];
}

const webSpeech = () =>
  Platform.OS === 'web' && typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;

// Browsers load their voice list in the background: ask now, so it is ready by the first tap.
webSpeech()?.getVoices();

/**
 * On the web, a natural voice the browser already has for the language (Edge's "Online (Natural)"
 * voices, Safari's premium ones): it starts at once and costs nothing, so it goes before the cloud
 * voice. The plain robotic voices don't count.
 */
function naturalWebVoice(lang: 'ar' | 'en'): Voice | null {
  const all = webSpeech()?.getVoices() ?? [];
  const natural = all.filter(
    (v) => v.lang.toLowerCase().replace('_', '-').startsWith(lang) && /natural|neural|premium|enhanced/i.test(v.name),
  );
  if (!natural.length) return null;
  const best = [...natural].sort((a, b) => Number(/sa/i.test(b.lang)) - Number(/sa/i.test(a.lang)))[0];
  return { identifier: best.voiceURI, name: best.name, language: best.lang, quality: Speech.VoiceQuality.Enhanced };
}

/** Splits a passage into sentences: short utterances sound more natural and avoid browser cut-offs. */
function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?؟؛;:،,])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * Reads a passage aloud `repeats` times with a short pause between readings.
 * Calls onRepeat(i) when reading i (1-based) starts and onDone at the end.
 * Returns a function that stops reading.
 */
export function readAloud(
  text: string,
  opts: { repeats: number; voice?: Voice | null; onRepeat?: (i: number) => void; onDone?: () => void },
): () => void {
  const lang = detectLanguage(text);
  const natural = naturalWebVoice(lang);
  if (natural) return deviceReadAloud(text, lang, { ...opts, voice: natural });
  if (cloudVoiceAvailable() && text.trim()) {
    // The natural voice first; the device voice only if it can't play.
    let stopDevice = () => {};
    let stopped = false;
    const cloud = playCloud(text.trim(), lang, opts);
    cloud.started
      .then(async (ok) => {
        if (ok || stopped) return;
        const voice = opts.voice?.name === 'cloud' ? await deviceVoice(lang) : opts.voice;
        if (stopped) return;
        if (voice) stopDevice = deviceReadAloud(text, lang, { ...opts, voice });
        else opts.onDone?.();
      })
      .catch(() => opts.onDone?.());
    return () => {
      stopped = true;
      cloud.stop();
      stopDevice();
    };
  }
  return deviceReadAloud(text, lang, opts);
}

function deviceReadAloud(
  text: string,
  lang: 'ar' | 'en',
  opts: { repeats: number; voice?: Voice | null; onRepeat?: (i: number) => void; onDone?: () => void },
): () => void {
  const parts = sentences(text);
  let stopped = false;
  let pause: ReturnType<typeof setTimeout> | undefined;

  const sayPart = (round: number, index: number) => {
    if (stopped) return;
    if (index === 0) opts.onRepeat?.(round);
    const next = () => {
      if (stopped) return;
      if (index + 1 < parts.length) sayPart(round, index + 1);
      else if (round < opts.repeats) pause = setTimeout(() => sayPart(round + 1, 0), 1200);
      else opts.onDone?.();
    };
    Speech.speak(parts[index], {
      language: opts.voice?.language ?? (lang === 'ar' ? 'ar-SA' : 'en-US'),
      voice: opts.voice?.identifier || undefined,
      rate: lang === 'ar' ? 0.85 : 0.92,
      onDone: next,
      onStopped: () => {},
      onError: next,
    });
  };

  if (!parts.length) {
    opts.onDone?.();
    return () => {};
  }
  Speech.stop()
    .catch(() => {})
    .finally(() => sayPart(1, 0));

  return () => {
    stopped = true;
    if (pause) clearTimeout(pause);
    Speech.stop().catch(() => {});
  };
}

export function stopReading(): void {
  stopCloud();
  Speech.stop().catch(() => {});
}
