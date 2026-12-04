/**
 * The natural cloud voice (netlify/functions/tts.mts) for the web app. Each passage is
 * fetched once and kept for the session; playback goes through one shared <audio>
 * element that is unlocked on the first tap, because iPhones only let a page play
 * sound it started from a tap.
 */
import { Platform } from 'react-native';

import { accessToken } from '@/lib/supabase';

const ENDPOINT = '/.netlify/functions/tts';

/** Arabic voices a student can pick in Settings (the server maps each to an Azure voice). */
export type ArabicVoice = 'hamdan' | 'fatima' | 'hamed' | 'zariyah';
export const ARABIC_VOICES: ArabicVoice[] = ['hamdan', 'fatima', 'hamed', 'zariyah'];
let arabicVoice: ArabicVoice = 'hamdan';

/** Called when the setting loads or changes. */
export function setArabicVoice(v: ArabicVoice): void {
  arabicVoice = v;
}

/** A valid, very short silent WAV, played once on the first tap to unlock audio on iPhones. */
function silence(): string {
  const samples = 800; // 0.1 s at 8 kHz, 8-bit mono
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => [...text].forEach((ch, k) => bytes.set([ch.charCodeAt(0)], at + k));
  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  ascii(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit silence is the middle value
  return `data:audio/wav;base64,${btoa(String.fromCharCode(...bytes))}`;
}

let off = Platform.OS !== 'web' || typeof window === 'undefined';
let player: HTMLAudioElement | null = null;
const clips = new Map<string, string>();

function shared(): HTMLAudioElement {
  if (!player) player = new Audio();
  return player;
}

if (!off) {
  const unlock = () => {
    const a = shared();
    a.src = silence();
    a.play().catch(() => {});
    window.removeEventListener('pointerdown', unlock);
    window.removeEventListener('keydown', unlock);
  };
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);
}

/** True while the cloud voice may work here (the web app, and the site has it set up). */
export function cloudVoiceAvailable(): boolean {
  return !off;
}

/** An object URL for the passage's audio, or null when the cloud voice can't read it now. */
async function clip(text: string, lang: 'ar' | 'en'): Promise<string | null> {
  const voice = lang === 'ar' ? arabicVoice : undefined;
  const key = `${lang}|${voice ?? ''}|${text}`;
  const known = clips.get(key);
  if (known) return known;
  // Only for signed-in accounts; without one the device voice reads instead.
  const token = await accessToken();
  if (!token) return null;
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ text, lang, voice }),
    });
  } catch {
    return null;
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio/')) {
    // Not set up on this site (or the local dev server): stop asking for the rest of the visit.
    if (res.status === 503 || res.status === 404 || res.ok) off = true;
    return null;
  }
  const url = URL.createObjectURL(await res.blob());
  clips.set(key, url);
  return url;
}

/**
 * Plays the passage `repeats` times with a pause between readings. Resolves false when the
 * cloud voice could not start (the caller then uses the device voice). The returned
 * `stop` ends playback at any point.
 */
export function playCloud(
  text: string,
  lang: 'ar' | 'en',
  opts: { repeats: number; onRepeat?: (i: number) => void; onDone?: () => void },
): { started: Promise<boolean>; stop: () => void } {
  let stopped = false;
  let pause: ReturnType<typeof setTimeout> | undefined;
  const audio = shared();
  const stop = () => {
    stopped = true;
    if (pause) clearTimeout(pause);
    audio.onended = null;
    audio.pause();
  };
  const started = clip(text, lang).then(async (url) => {
    if (stopped || !url) return !!url;
    const play = async (round: number): Promise<boolean> => {
      if (stopped) return true;
      opts.onRepeat?.(round);
      audio.onended = () => {
        if (stopped) return;
        if (round < opts.repeats) pause = setTimeout(() => void play(round + 1), 1200);
        else opts.onDone?.();
      };
      audio.src = url;
      try {
        await audio.play();
        return true;
      } catch {
        return false;
      }
    };
    return play(1);
  });
  return { started, stop };
}

export function stopCloud(): void {
  player?.pause();
}
