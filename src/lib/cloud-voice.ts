/**
 * The natural cloud voice (netlify/functions/tts.mts) for the web app. Each passage is
 * fetched once and kept for the session; playback goes through one shared <audio>
 * element that is unlocked on the first tap, because iPhones only let a page play
 * sound it started from a tap.
 */
import { Platform } from 'react-native';

import { accessToken } from '@/lib/supabase';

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

/** An object URL for the passage's audio, or null when the cloud voice can't read it now. */
async function clip(text: string, lang: 'ar' | 'en'): Promise<string | null> {
  const key = `${lang}|${text}`;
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
  const url = URL.createObjectURL(await res.blob());
  clips.set(key, url);
  return url;
}

/**
 * Plays the passage `repeats` times with a pause between readings. Resolves false when the
 * cloud voice could not start (the caller then uses the device voice). The returned
 * `stop` ends playback at any point.
 */
/** Short sentences, so the first one can start while the rest are still loading. */
function splitParts(text: string): string[] {
  const parts = text
    .split(/(?<=[.!?؟؛;:،,])\s+|\n+/u)
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.length ? parts : [text];
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Read-aloud speed: a fixed number, or a function that gives the current one. */
export type Speed = number | (() => number);

export function speedNow(speed: Speed | undefined): number {
  return typeof speed === 'function' ? speed() : (speed ?? 1);
}

export function playCloud(
  text: string,
  lang: 'ar' | 'en',
  opts: { repeats: number; speed?: Speed; onRepeat?: (i: number) => void; onDone?: () => void },
): { started: Promise<boolean>; stop: () => void } {
  let stopped = false;
  let finishClip: (() => void) | null = null;
  const audio = shared();
  const stop = () => {
    stopped = true;
    audio.onended = null;
    audio.pause();
    finishClip?.();
  };
  const parts = splitParts(text);
  let resolveStarted: (ok: boolean) => void = () => {};
  const started = new Promise<boolean>((resolve) => {
    resolveStarted = resolve;
  });

  // Starts one clip: `ok` says whether it began; `ended` resolves when it finishes (or on stop).
  const startClip = async (url: string): Promise<{ ok: boolean; ended: Promise<void> }> => {
    const ended = new Promise<void>((resolve) => {
      finishClip = resolve;
      audio.onended = () => resolve();
    });
    audio.src = url;
    // Read the speed at each clip, so a change applies from the next part on.
    audio.playbackRate = speedNow(opts.speed);
    try {
      await audio.play();
      return { ok: true, ended };
    } catch {
      return { ok: false, ended };
    }
  };

  const run = async () => {
    let pending = clip(parts[0], lang);
    for (let round = 1; round <= opts.repeats; round++) {
      for (let k = 0; k < parts.length; k++) {
        const first = round === 1 && k === 0;
        const url = await pending;
        if (stopped) return;
        if (!url) {
          // Nothing could be fetched: the first sentence tells the caller to use the device voice.
          if (first) resolveStarted(false);
          else opts.onDone?.();
          return;
        }
        // Fetch the next sentence while this one plays.
        if (k + 1 < parts.length) pending = clip(parts[k + 1], lang);
        if (k === 0) opts.onRepeat?.(round);
        const { ok, ended } = await startClip(url);
        if (first) resolveStarted(ok);
        if (!ok) {
          if (!first) opts.onDone?.();
          return;
        }
        await ended;
        if (stopped) return;
      }
      if (round < opts.repeats) {
        await wait(1200);
        if (stopped) return;
        pending = clip(parts[0], lang);
      }
    }
    opts.onDone?.();
  };
  run().catch(() => resolveStarted(false));

  return { started, stop };
}

export function stopCloud(): void {
  player?.pause();
}
