/**
 * Answer by voice (web app): records the microphone, turns it into a small WAV in the
 * browser, and sends it to netlify/functions/stt.mts, which asks Azure for the text.
 * Only the text comes back and only the text is kept; the recording lives in memory
 * until it is sent, and is never saved on the device or the server.
 *
 * Behind a flag while it is new: EXPO_PUBLIC_VOICE_ANSWER=1 at build time (on in
 * Netlify deploy previews, see netlify.toml).
 */
import { Platform } from 'react-native';

import { accessToken } from '@/lib/supabase';
import { WAV_RATE, downsample, encodeWav } from '@/lib/wav';

const ENDPOINT = '/.netlify/functions/stt';
/** Azure's limit for short audio is 60 s; stop a little before so the file always fits. */
export const MAX_RECORD_SECONDS = 55;

export type VoiceErrorCode = 'mic_denied' | 'no_mic' | 'sign_in' | 'limit' | 'free_voice' | 'too_long' | 'off' | 'network' | 'busy';

export class VoiceError extends Error {
  constructor(public code: VoiceErrorCode) {
    super(code);
  }
}

/** True when the voice answer button should show: flag on, web app, and a browser that can record. */
export function voiceAnswerEnabled(): boolean {
  return (
    process.env.EXPO_PUBLIC_VOICE_ANSWER === '1' &&
    Platform.OS === 'web' &&
    typeof navigator !== 'undefined' &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof window !== 'undefined' &&
    !!(window.AudioContext || (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext)
  );
}

export type Recording = {
  /** Stops and returns the WAV, or null when nothing was recorded. */
  stop: () => Promise<{ wav: Uint8Array; seconds: number } | null>;
  /** Stops and throws the recording away. */
  cancel: () => void;
};

/**
 * Starts recording. Call it straight from a tap: iPhones only allow audio that a tap started.
 * `onLimit` fires when the recording reaches MAX_RECORD_SECONDS; the caller should then stop it.
 */
export async function startRecording(onLimit: () => void): Promise<Recording> {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  // Create the audio context inside the tap, before any await.
  const ctx = new Ctx();
  void ctx.resume();
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
    });
  } catch (e) {
    void ctx.close();
    const name = (e as { name?: string })?.name;
    throw new VoiceError(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'no_mic' : 'mic_denied');
  }
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessor is old but works on every browser, Safari on iPhone included.
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  let length = 0;
  let done = false;
  const limit = MAX_RECORD_SECONDS * ctx.sampleRate;
  node.onaudioprocess = (ev) => {
    if (done) return;
    const data = ev.inputBuffer.getChannelData(0);
    chunks.push(new Float32Array(data));
    length += data.length;
    if (length >= limit) onLimit();
  };
  source.connect(node);
  // Some browsers only run the processor when it is connected to the output; it writes silence.
  node.connect(ctx.destination);

  const end = () => {
    done = true;
    node.onaudioprocess = null;
    try {
      source.disconnect();
      node.disconnect();
    } catch {
      // already disconnected
    }
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    stop: async () => {
      if (done) return null;
      const rate = ctx.sampleRate;
      end();
      if (!length) return null;
      const all = new Float32Array(Math.min(length, limit));
      let at = 0;
      for (const c of chunks) {
        if (at >= all.length) break;
        all.set(c.subarray(0, all.length - at), at);
        at += c.length;
      }
      chunks.length = 0;
      const samples = downsample(all, rate, WAV_RATE);
      return { wav: encodeWav(samples, WAV_RATE), seconds: samples.length / WAV_RATE };
    },
    cancel: () => {
      chunks.length = 0;
      end();
    },
  };
}

/** Sends the recording to be turned into text. Returns '' when no speech was heard. */
export async function transcribe(wav: Uint8Array, lang: 'ar' | 'en'): Promise<string> {
  const token = await accessToken();
  if (!token) throw new VoiceError('sign_in');
  let res: Response;
  try {
    res = await fetch(`${ENDPOINT}?lang=${lang}`, {
      method: 'POST',
      headers: { 'content-type': 'audio/wav', authorization: `Bearer ${token}` },
      body: wav as BodyInit,
    });
  } catch {
    throw new VoiceError('network');
  }
  const data = (await res.json().catch(() => null)) as { text?: string; error?: string } | null;
  if (!res.ok || !data) {
    if (res.status === 401) throw new VoiceError('sign_in');
    if (data?.error === 'voice_free_used') throw new VoiceError('free_voice');
    if (res.status === 402 || res.status === 429) throw new VoiceError('limit');
    if (res.status === 413) throw new VoiceError('too_long');
    if (res.status === 503 || res.status === 404 || data?.error === 'off') throw new VoiceError('off');
    throw new VoiceError('busy');
  }
  return String(data.text ?? '').trim();
}
