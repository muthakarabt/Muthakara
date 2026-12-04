/**
 * Natural voice for reading passages aloud, at /.netlify/functions/tts, using Azure AI Speech
 * neural voices. Browsers' own voices are robotic or missing (Chrome on a computer has no
 * Arabic voice at all), so the web app asks here first and falls back to the device voice.
 *
 * POST { "text": "...", "lang": "ar" | "en", "voice"?: "hamdan" | "fatima" | "hamed" | "zariyah" } → audio/mpeg
 * The Arabic voice is the student's pick in Settings (../lib/voices.ts); TTS_VOICE_AR sets the default.
 * Header: Authorization: Bearer <Supabase access token> (signed-in accounts only)
 *
 * Cost stays at zero on Azure's free tier (F0: 500,000 characters a month, and a free
 * resource simply stops at its limit instead of charging). On top of that:
 * - every passage is synthesised once and kept, so playing it again costs nothing;
 * - TTS_MONTHLY_CHARS (default 450,000) stops new audio before the free allowance runs out;
 * - only signed-in accounts can use it, so the allowance can't be used up from outside the app;
 * - TTS_USER_DAILY (default 200) new passages per account per day;
 * - TTS_IP_DAILY (default 200) new passages per internet address per day;
 * - per-minute limits per account and address (../lib/rate-limit.ts).
 *
 * Settings (Netlify environment variables):
 *   AZURE_SPEECH_KEY     key 1 of the Speech resource in the Azure portal
 *   AZURE_SPEECH_REGION  its region, e.g. uaenorth or westeurope
 */
import { getStore } from '@netlify/blobs';

import { bearer, signedIn } from '../lib/auth.ts';
import { burst, clientIp } from '../lib/rate-limit.ts';
import { arabicVoice } from '../lib/voices.ts';
import { note, seen } from '../lib/watch.ts';

const MAX_CHARS = 1500;
const ENGLISH = { lang: 'en-US', name: process.env.TTS_VOICE_EN || 'en-US-JennyNeural', rate: '-4%' };

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

const fail = (status: number, error: string) =>
  new Response(JSON.stringify({ error }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  });

const audio = (body: ArrayBuffer) =>
  new Response(body, {
    headers: {
      'content-type': 'audio/mpeg',
      'cache-control': 'private, max-age=604800',
      'cross-origin-resource-policy': 'same-origin',
    },
  });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const xml = (t: string) =>
  t.replace(/[<>&'"]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[ch]!);

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return fail(405, 'method');
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return fail(503, 'off');
  // Only signed-in accounts: the voice is paid for by the site.
  const caller = await signedIn(req);
  if (!caller) {
    if (bearer(req)) await note('bad_token', clientIp(req), 'tts');
    return fail(401, 'sign_in');
  }
  const { userId } = caller;
  await seen(clientIp(req), userId);
  // Even passages already made count here, so a script cannot hammer the function.
  const quick = await burst(req, userId, 'tts');
  if (!quick.ok) {
    await note('rate_limited', quick.scope === 'user' ? userId : clientIp(req), `tts (${quick.scope})`);
    return fail(429, 'limit');
  }

  let body: { text?: unknown; lang?: unknown; voice?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, 'bad');
  }
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return fail(400, 'bad');
  if (text.length > MAX_CHARS) return fail(413, 'too_long');
  const voice =
    body.lang === 'en' ? ENGLISH : { ...arabicVoice(body.voice, process.env.TTS_VOICE_AR || undefined), rate: '-8%' };

  // Already made once: play it again for free.
  const clips = getStore('tts-audio');
  const id = await sha256(`${voice.name}|${voice.rate}|${text}`);
  const cached = await clips.get(id, { type: 'arrayBuffer' });
  if (cached) return audio(cached);

  // New audio: check the monthly and per-address allowances first.
  const usage = getStore('tts-usage');
  const month = new Date().toISOString().slice(0, 7);
  const day = new Date().toISOString().slice(0, 10);
  const ip = clientIp(req);
  const [used, byIp, byUser] = await Promise.all([
    usage.get(`${month}/chars`).then((v) => Number(v) || 0),
    usage.get(`${day}/ip/${ip}`).then((v) => Number(v) || 0),
    usage.get(`${day}/user/${userId}`).then((v) => Number(v) || 0),
  ]);
  if (
    used + text.length > num('TTS_MONTHLY_CHARS', 450_000) ||
    byIp >= num('TTS_IP_DAILY', 200) ||
    byUser >= num('TTS_USER_DAILY', 200)
  )
    return fail(429, 'limit');

  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.lang}">` +
    `<voice name="${voice.name}"><prosody rate="${voice.rate}">${xml(text)}</prosody></voice></speak>`;
  let res: Response;
  try {
    res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'muthakara-tts',
      },
      body: ssml,
    });
  } catch {
    return fail(502, 'busy');
  }
  if (!res.ok) {
    console.error('Azure speech failed', res.status);
    // 401/403: wrong key or region. 429: the free allowance or rate limit was reached.
    return fail(res.status === 429 || res.status === 403 ? 429 : 502, res.status === 401 ? 'off' : 'busy');
  }
  const clip = await res.arrayBuffer();
  await Promise.all([
    clips.set(id, clip),
    usage.set(`${month}/chars`, String(used + text.length)),
    usage.set(`${day}/ip/${ip}`, String(byIp + 1)),
    usage.set(`${day}/user/${userId}`, String(byUser + 1)),
  ]);
  return audio(clip);
};
