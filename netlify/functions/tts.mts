/**
 * Natural voice for reading passages aloud, at /.netlify/functions/tts, using Azure AI Speech
 * neural voices. Browsers' own voices are robotic or missing (Chrome on a computer has no
 * Arabic voice at all), so the web app asks here first and falls back to the device voice.
 *
 * POST { "text": "...", "lang": "ar" | "en" } → audio/mpeg
 *
 * Cost stays at zero on Azure's free tier (F0: 500,000 characters a month, and a free
 * resource simply stops at its limit instead of charging). On top of that:
 * - every passage is synthesised once and kept, so playing it again costs nothing;
 * - TTS_MONTHLY_CHARS (default 450,000) stops new audio before the free allowance runs out;
 * - TTS_IP_DAILY (default 1500) new pieces per internet address per day (the app sends a
 *   passage in pieces, a short one first so reading starts at once).
 *
 * Settings (Netlify environment variables):
 *   AZURE_SPEECH_KEY     key 1 of the Speech resource in the Azure portal
 *   AZURE_SPEECH_REGION  its region, e.g. uaenorth or westeurope
 */
import { getStore } from '@netlify/blobs';

const MAX_CHARS = 1500;
const VOICES = {
  ar: { lang: 'ar-SA', name: process.env.TTS_VOICE_AR || 'ar-SA-HamedNeural', rate: '-8%' },
  en: { lang: 'en-US', name: process.env.TTS_VOICE_EN || 'en-US-JennyNeural', rate: '-4%' },
} as const;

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

/**
 * GET: a health check that says whether the voice is set up and how long Azure takes for two
 * words (it never returns the key or region). Lets a slow or robotic "Listen" be traced.
 */
async function health(key: string | undefined, region: string | undefined): Promise<Response> {
  const out = (body: object) =>
    new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  if (!key || !region) return out({ configured: false });
  const voice = VOICES.ar;
  const started = Date.now();
  try {
    const res = await fetch(`https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
      method: 'POST',
      headers: {
        'Ocp-Apim-Subscription-Key': key,
        'Content-Type': 'application/ssml+xml',
        'X-Microsoft-OutputFormat': 'audio-24khz-48kbitrate-mono-mp3',
        'User-Agent': 'muthakara-tts',
      },
      body: `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${voice.lang}"><voice name="${voice.name}">بسم الله</voice></speak>`,
    });
    const bytes = (await res.arrayBuffer()).byteLength;
    return out({ configured: true, voice: voice.name, azureStatus: res.status, bytes, ms: Date.now() - started });
  } catch {
    return out({ configured: true, voice: voice.name, azureStatus: 'unreachable', ms: Date.now() - started });
  }
}

export default async (req: Request): Promise<Response> => {
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (req.method === 'GET') return health(key, region);
  if (req.method !== 'POST') return fail(405, 'method');
  if (!key || !region) return fail(503, 'off');

  let body: { text?: unknown; lang?: unknown };
  try {
    body = await req.json();
  } catch {
    return fail(400, 'bad');
  }
  const text = typeof body.text === 'string' ? body.text.replace(/\s+/g, ' ').trim() : '';
  if (!text) return fail(400, 'bad');
  if (text.length > MAX_CHARS) return fail(413, 'too_long');
  const voice = VOICES[body.lang === 'en' ? 'en' : 'ar'];

  // Already made once: play it again for free.
  const clips = getStore('tts-audio');
  const id = await sha256(`${voice.name}|${voice.rate}|${text}`);
  const cached = await clips.get(id, { type: 'arrayBuffer' });
  if (cached) return audio(cached);

  // New audio: check the monthly and per-address allowances first.
  const usage = getStore('tts-usage');
  const month = new Date().toISOString().slice(0, 7);
  const day = new Date().toISOString().slice(0, 10);
  const ip = (req.headers.get('x-nf-client-connection-ip') ?? 'unknown').replace(/[^\w.:-]/g, '');
  const [used, byIp] = await Promise.all([
    usage.get(`${month}/chars`).then((v) => Number(v) || 0),
    usage.get(`${day}/ip/${ip}`).then((v) => Number(v) || 0),
  ]);
  if (used + text.length > num('TTS_MONTHLY_CHARS', 450_000) || byIp >= num('TTS_IP_DAILY', 1500)) return fail(429, 'limit');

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
  ]);
  return audio(clip);
};
