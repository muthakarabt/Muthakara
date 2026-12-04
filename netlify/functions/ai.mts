/**
 * The app's built-in AI, at /.netlify/functions/ai: reads page photos and writes study questions with
 * Claude Haiku, using the app owner's Anthropic key (the ANTHROPIC_API_KEY environment
 * variable in Netlify). Users never see the key.
 *
 * Signed-in accounts get 5 free AI uses (see ../lib/allowance.ts), and daily ceilings
 * protect the credit. When a request is refused the app reads photos on the device instead.
 *
 * Usage page for the owner: open /.netlify/functions/ai?token=YOUR_ADMIN_TOKEN
 *
 * Settings (Netlify environment variables, all optional except the key):
 *   ANTHROPIC_API_KEY   the key from console.anthropic.com
 *   ADMIN_TOKEN         a password of your choice for the usage page
 *   AI_MODEL            default claude-haiku-5-5
 *   AI_TOTAL_DAILY, AI_USER_DAILY, AI_IP_DAILY   daily ceilings, see ../lib/allowance.ts
 */
import { getStore } from '@netlify/blobs';

import { AiError } from '../../src/lib/ai.ts';
import { admit, spendFreeUse } from '../lib/allowance.ts';
import { report, SIGN_LABELS } from '../lib/watch.ts';
import { readPhoto, writeQuestions, type ClaudeModel, type ImageData } from '../../src/lib/claude.ts';

type Body =
  | { action: 'read'; device: string; image: ImageData }
  | { action: 'questions'; device: string; text: string; lang: 'ar' | 'en'; count: number };

function reply(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      // The phone app calls from its own (non-web) origin.
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'content-type, authorization',
      'cross-origin-resource-policy': 'cross-origin',
    },
  });
}

/** A photo sent for reading, as base64 (about 3.4 MB of image; Claude takes up to 5 MB). */
const MAX_IMAGE_B64 = 4_500_000;

// Rough cost per request with Claude Haiku 5.5, in US dollars.
const KINDS = [
  ['read', 'صور', 0.0004],
  ['questions', 'أسئلة', 0.0006],
  ['split', 'رتّب', 0.0012],
  ['notes', 'كلمات وسؤال', 0.0003],
  ['judge', 'فحص المعنى', 0.00015],
  ['exam', 'نماذج الاختبار', 0.004],
  ['fix', 'تصحيح القراءة', 0.001],
  ['fixqa', 'تصحيح الأسئلة من الصفحات', 0.01],
  ['matn', 'متن المؤلف من الصفحات', 0.01],
  ['points', 'النقاط المهمة من الصور', 0.004],
] as const;

/** Compares two strings in time that does not depend on where they differ. */
function sameSecret(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

const esc = (t: string) => t.replace(/[<>&"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Signs of abuse from the last 7 days (../lib/watch.ts). */
function securityTable(rows: Awaited<ReturnType<typeof report>>): string {
  if (!rows.length) return '<h2>استخدام مريب</h2><p>ما فيه شي آخر 7 أيام.</p>';
  const time = (ms: number) => new Date(ms).toISOString().slice(11, 16);
  return `<h2>استخدام مريب (آخر 7 أيام)</h2>
<p>«مين» رقم حساب أو عنوان IP. الحساب تلقاه في Supabase ← Authentication ← Users. الطلبات المرفوضة ما كلّفت شي.</p>
<table><tr><th>اليوم</th><th>وش صار</th><th>مين</th><th>كم مرة</th><th>من–إلى (UTC)</th><th>تفاصيل</th></tr>${rows
    .slice(0, 200)
    .map(
      (r) =>
        `<tr><td>${r.day}</td><td>${SIGN_LABELS[r.sign]}</td><td>${esc(r.who)}</td><td>${r.noted.count}</td><td>${time(r.noted.first)}–${time(r.noted.last)}</td><td>${esc(r.noted.detail)}</td></tr>`,
    )
    .join('')}</table>`;
}

async function usagePage(token: string | null): Promise<Response> {
  const admin = process.env.ADMIN_TOKEN;
  // A short admin password is easy to guess; refuse it rather than show the page.
  if (!admin || admin.length < 16 || !token || !sameSecret(token, admin)) return new Response('Not found', { status: 404 });
  const store = getStore('ai-usage');
  const rows: string[] = [];
  let monthCost = 0;
  for (let i = 0; i < 30; i++) {
    const day = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    const [users, ...counts] = await Promise.all([
      store.list({ prefix: `${day}/user/` }).then((r) => r.blobs.length),
      ...KINDS.map(([k]) => store.get(`${day}/${k}`).then((v) => Number(v) || 0)),
    ]);
    const cost = counts.reduce((sum, n, k) => sum + n * KINDS[k][2], 0);
    monthCost += cost;
    if (i < 14 || counts.some(Boolean))
      rows.push(`<tr><td>${day}</td><td>${users}</td>${counts.map((n) => `<td>${n}</td>`).join('')}<td>$${cost.toFixed(3)}</td></tr>`);
  }
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>استخدام الذكاء الاصطناعي</title><style>body{font-family:system-ui;margin:16px;background:#f7f5ef;color:#1d2b25}
table{border-collapse:collapse;width:100%;background:#fff}td,th{padding:8px;border-bottom:1px solid #e5e0d5;text-align:center}
th{background:#1f6f5c;color:#fff}.big{font-size:22px;font-weight:700}</style></head><body>
<h2>استخدام الذكاء الاصطناعي</h2>
<p class="big">تقريباً $${monthCost.toFixed(2)} آخر 30 يوم</p>
<p>تقدير تقريبي. الرقم الدقيق في console.anthropic.com ← Usage.</p>
<table><tr><th>اليوم (UTC)</th><th>حسابات</th>${KINDS.map(([, label]) => `<th>${label}</th>`).join('')}<th>التكلفة</th></tr>${rows.join('')}</table>
${securityTable(await report(7).catch(() => []))}
</body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export default async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return reply(204, null);
  if (req.method === 'GET') return usagePage(new URL(req.url).searchParams.get('token'));
  if (req.method !== 'POST') return reply(405, { error: 'method' });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return reply(503, { error: 'off' });

  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return reply(400, { error: 'bad' });
  }
  const device = String(body?.device ?? '').replace(/[^\w-]/g, '').slice(0, 64);
  if (!device) return reply(400, { error: 'bad' });
  if (
    body.action === 'read' &&
    !(
      typeof body.image?.base64 === 'string' &&
      body.image.base64.length <= MAX_IMAGE_B64 &&
      /^[A-Za-z0-9+/=]+$/.test(body.image.base64) &&
      /^image\/(jpeg|png)$/.test(body.image.mediaType)
    )
  )
    return reply(400, { error: 'bad' });
  if (body.action === 'questions' && !(typeof body.text === 'string' && body.text.trim()))
    return reply(400, { error: 'bad' });
  if (body.action !== 'read' && body.action !== 'questions') return reply(400, { error: 'bad' });

  const gate = await admit(req, body.action);
  if (!gate.ok) return reply(gate.status, { error: gate.error });

  const model = (process.env.AI_MODEL || 'claude-haiku-5-5') as ClaudeModel;
  try {
    if (body.action === 'read') {
      const text = await readPhoto(key, model, body.image);
      return reply(200, { text, left: await spendFreeUse(gate) });
    }
    const count = Math.max(1, Math.min(10, Number(body.count) || 5));
    const lang = body.lang === 'en' ? 'en' : 'ar';
    const questions = await writeQuestions(key, model, body.text.slice(0, 12000), lang, count);
    return reply(200, { questions, left: await spendFreeUse(gate) });
  } catch (e) {
    const kind = e instanceof AiError ? e.kind : 'other';
    console.error('claude call failed:', kind);
    // The owner's credit or key problems are not the user's to fix: show them as "busy".
    return reply(kind === 'limit' ? 429 : 502, { error: kind === 'limit' ? 'limit' : 'busy' });
  }
};
