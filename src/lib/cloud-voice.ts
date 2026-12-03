/**
 * The natural cloud voice (netlify/functions/tts.mts) for the web app. Each passage is
 * fetched in pieces and kept on the device; playback goes through one shared <audio>
 * element that is unlocked on the first tap, because iPhones only let a page play
 * sound it started from a tap.
 */
import { Platform } from 'react-native';

import { textKey, voiceChunks } from '@/lib/voice-chunks';

const ENDPOINT = '/.netlify/functions/tts';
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

/** Audio heard once is kept on the device, so the next time it plays at once and costs nothing. */
const STORE = 'muthakara-voice-v1';
const storeKey = (lang: string, text: string) => `${location.origin}/__voice/${lang}/${textKey(text)}`;

async function fromDevice(key: string): Promise<Blob | null> {
  try {
    if (typeof caches === 'undefined') return null;
    const hit = await (await caches.open(STORE)).match(key);
    return hit ? await hit.blob() : null;
  } catch {
    return null;
  }
}

function keepOnDevice(key: string, blob: Blob): void {
  if (typeof caches === 'undefined') return;
  caches
    .open(STORE)
    .then((c) => c.put(key, new Response(blob, { headers: { 'content-type': blob.type || 'audio/mpeg' } })))
    .catch(() => {});
}

const pending = new Map<string, Promise<string | null>>();

/** An object URL for a piece's audio, or null when the cloud voice can't read it now. */
function clip(text: string, lang: 'ar' | 'en'): Promise<string | null> {
  const key = `${lang}|${text}`;
  const known = clips.get(key);
  if (known) return Promise.resolve(known);
  const asked = pending.get(key);
  if (asked) return asked;
  const p = fetchClip(text, lang).then((url) => {
    pending.delete(key);
    if (url) clips.set(key, url);
    return url;
  });
  pending.set(key, p);
  return p;
}

async function fetchClip(text: string, lang: 'ar' | 'en'): Promise<string | null> {
  const stored = storeKey(lang, text);
  const kept = await fromDevice(stored);
  if (kept) return URL.createObjectURL(kept);
  let res: Response;
  try {
    res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, lang }),
    });
  } catch {
    return null;
  }
  if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('audio/')) {
    // Not set up on this site (or the local dev server): stop asking for the rest of the visit.
    if (res.status === 503 || res.status === 404 || res.ok) off = true;
    return null;
  }
  const blob = await res.blob();
  keepOnDevice(stored, blob);
  return URL.createObjectURL(blob);
}

/**
 * Plays the passage `repeats` times with a pause between readings. The passage goes in pieces:
 * the short first one starts playing as soon as it arrives while the rest are fetched behind it.
 * `started` resolves false when the cloud voice could not start (the caller then uses the device
 * voice). The returned `stop` ends playback at any point.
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
  const pieces = voiceChunks(text);
  const first = clip(pieces[0] ?? '', lang);
  // Fetch the rest one after another behind the first, so they are ready in time.
  void first.then(async (ok) => {
    for (const piece of pieces.slice(1)) {
      if (!ok || stopped) return;
      ok = await clip(piece, lang);
    }
  });

  const playPiece = async (round: number, index: number): Promise<boolean> => {
    if (stopped) return true;
    const url = await clip(pieces[index], lang);
    if (stopped) return true;
    if (!url) {
      opts.onDone?.();
      return false;
    }
    if (index === 0) opts.onRepeat?.(round);
    audio.onended = () => {
      if (stopped) return;
      if (index + 1 < pieces.length) void playPiece(round, index + 1);
      else if (round < opts.repeats) pause = setTimeout(() => void playPiece(round + 1, 0), 1200);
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

  const started = first.then((url) => (stopped || !url ? !!url : playPiece(1, 0)));
  return { started, stop };
}

export function stopCloud(): void {
  player?.pause();
}
