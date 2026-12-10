/**
 * Speech to text for spoken answers, at /.netlify/functions/stt, using Azure AI Speech
 * (the same Speech resource and key as the natural voice in tts.mts).
 *
 * POST the recording as the body, 16 kHz 16-bit mono WAV, with
 *   ?lang=ar|en
 *   Authorization: Bearer <Supabase access token>
 * → { "text": "..." }
 *
 * Privacy: the recording is passed straight to Azure and dropped. Nothing here stores
 * audio; only a running count of seconds is kept, to stay inside the free allowance.
 *
 * Azure's free tier (F0) gives 5 audio hours a month and then simply stops; the owner chose to
 * pay beyond that (paid tier S0, about $1 per audio hour). On top of that:
 * - only signed-in accounts may use it, inside the AI daily ceilings (../lib/allowance.ts),
 *   and it never spends the 5 free AI uses;
 * - STT_MONTHLY_SECONDS (default 180,000 = 50 hours) for the whole site a month. Beyond Azure's
 *   5 free hours this needs the Speech resource on the paid tier (S0), about $1 an hour;
 * - STT_ALERT_SECONDS (default 162,000 = 45 hours) tells the owner once a month (../lib/voice-alert.ts);
 * - STT_FREE_MONTHLY_SECONDS (default 300 = 5 minutes) per account a month without a subscription;
 * - STT_SUBSCRIBER_DAILY_SECONDS (default 3600 = 1 hour) per subscriber a day;
 * - each recording is at most 60 seconds (Azure's limit for short audio).
 */
import { getStore } from '@netlify/blobs';

import { admit } from '../lib/allowance.ts';
import { checkVoiceHours } from '../lib/voice-alert.ts';

const MAX_SECONDS = 60;
const BYTES_PER_SECOND = 16000 * 2; // 16 kHz, 16-bit, mono
const WAV_HEADER = 44;
const LANGS = { ar: 'ar-SA', en: 'en-US' } as const;

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export default async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') return json(405, { error: 'method' });
  const key = process.env.AZURE_SPEECH_KEY;
  const region = process.env.AZURE_SPEECH_REGION;
  if (!key || !region) return json(503, { error: 'off' });

  const lang = LANGS[new URL(req.url).searchParams.get('lang') === 'en' ? 'en' : 'ar'];
  const wav = await req.arrayBuffer().catch(() => null);
  if (!wav || wav.byteLength <= WAV_HEADER || new TextDecoder().decode(wav.slice(0, 4)) !== 'RIFF')
    return json(400, { error: 'bad' });
  const seconds = Math.ceil((wav.byteLength - WAV_HEADER) / BYTES_PER_SECOND);
  if (seconds > MAX_SECONDS) return json(413, { error: 'too_long' });

  const gate = await admit(req, 'voice', false);
  if (!gate.ok) return json(gate.status, { error: gate.error });

  const usage = getStore('stt-usage');
  const month = new Date().toISOString().slice(0, 7);
  const used = Number(await usage.get(`${month}/seconds`)) || 0;
  if (used + seconds > num('STT_MONTHLY_SECONDS', 180_000)) return json(429, { error: 'limit' });
  // Without a subscription: a few minutes a month per account (the owner's choice); subscribers have none.
  const free = !gate.subscribed && !gate.unlimited;
  const mine = `${month}/user/${gate.userId}`;
  const myUsed = free ? Number(await usage.get(mine)) || 0 : 0;
  if (free && myUsed + seconds > num('STT_FREE_MONTHLY_SECONDS', 300)) return json(402, { error: 'voice_free_used' });
  // Subscribers: one hour of recitation a day (the owner's decision). Unlimited accounts are exempt.
  const paid = !free && !gate.unlimited;
  const dayKey = `${new Date().toISOString().slice(0, 10)}/user/${gate.userId}`;
  const myDay = paid ? Number(await usage.get(dayKey)) || 0 : 0;
  if (paid && myDay + seconds > num('STT_SUBSCRIBER_DAILY_SECONDS', 3600)) return json(429, { error: 'daily_limit' });

  let res: Response;
  try {
    res = await fetch(
      `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=${lang}&format=simple`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': key,
          'Content-Type': 'audio/wav; codecs=audio/pcm; samplerate=16000',
          Accept: 'application/json',
        },
        body: wav,
      },
    );
  } catch {
    return json(502, { error: 'busy' });
  }
  // Azure counts the audio it received, whatever the outcome.
  await usage.set(`${month}/seconds`, String(used + seconds));
  if (free) await usage.set(mine, String(myUsed + seconds));
  if (paid) await usage.set(dayKey, String(myDay + seconds));
  await checkVoiceHours(month, used, used + seconds);
  if (!res.ok) {
    console.error('Azure speech to text failed', res.status);
    return json(res.status === 429 || res.status === 403 ? 429 : 502, { error: res.status === 401 ? 'off' : 'busy' });
  }
  const data = (await res.json().catch(() => null)) as { RecognitionStatus?: string; DisplayText?: string } | null;
  if (data?.RecognitionStatus === 'Success') return json(200, { text: String(data.DisplayText ?? '').trim() });
  // NoMatch / InitialSilenceTimeout: nothing that sounded like speech.
  if (data?.RecognitionStatus === 'NoMatch' || data?.RecognitionStatus === 'InitialSilenceTimeout')
    return json(200, { text: '' });
  return json(502, { error: 'busy' });
};
