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
import { admit, limits, spendFreeUse } from '../lib/allowance.ts';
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

// Rough cost per request with Claude Haiku 5.5, in US dollars.
const KINDS = [
  ['read', 'صور', 0.0004],
  ['questions', 'أسئلة', 0.0006],
  ['split', 'رتّب', 0.0012],
  ['notes', 'كلمات وسؤال', 0.0003],
  ['judge', 'فحص المعنى', 0.00015],
] as const;

const esc = (t: string) => t.replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

/** Today at a glance, with a red warning when something looks like abuse. */
async function todayWatch(store: ReturnType<typeof getStore>): Promise<string> {
  const day = new Date().toISOString().slice(0, 10);
  const lim = limits();
  const [total, accounts, ipUsers, userKeys] = await Promise.all([
    store.get(`${day}/total`).then((v) => Number(v) || 0),
    store.list({ prefix: 'account/' }).then((r) => r.blobs.map((b) => b.key)),
    store.list({ prefix: `${day}/ipuser/` }).then((r) => r.blobs.map((b) => b.key)),
    store.list({ prefix: `${day}/user/` }).then((r) => r.blobs.map((b) => b.key)),
  ]);
  const newToday = (await Promise.all(accounts.slice(0, 2000).map((k) => store.get(k)))).filter((d) => d === day).length;
  // Accounts per internet address today.
  const perIp = new Map<string, number>();
  for (const k of ipUsers) {
    const ip = k.slice(`${day}/ipuser/`.length).split('/')[0];
    perIp.set(ip, (perIp.get(ip) ?? 0) + 1);
  }
  const busyIps = [...perIp].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const users = await Promise.all(
    userKeys.slice(0, 300).map(async (k) => [k.slice(`${day}/user/`.length), Number(await store.get(k)) || 0] as const),
  );
  const topUsers = users.sort((a, b) => b[1] - a[1]).slice(0, 5);

  const warnings: string[] = [];
  if (total >= lim.total) warnings.push(`وصل الموقع للسقف اليومي (${lim.total} طلب). الذكاء متوقف للكل لين بكرة.`);
  else if (total >= lim.total * 0.8) warnings.push(`الموقع قريب من السقف اليومي: ${total} من ${lim.total}.`);
  for (const [ip, n] of busyIps)
    if (n >= lim.accountsPerIp) warnings.push(`${n} حسابات مختلفة استخدمت الذكاء من نفس العنوان ${esc(ip)} اليوم. ممكن حسابات وهمية.`);
  if (newToday >= 50) warnings.push(`${newToday} حساب جديد اليوم. لو ما عندك حملة إعلانية، هذا رقم غريب.`);

  const list = (rows: readonly (readonly [string, number])[], label: string) =>
    rows.length ? `<table><tr><th>${label}</th><th>العدد</th></tr>${rows.map(([k, n]) => `<tr><td>${esc(k)}</td><td>${n}</td></tr>`).join('')}</table>` : '';
  return `${warnings.length ? `<div class="warn">${warnings.map((w) => `⚠️ ${w}`).join('<br>')}</div>` : '<div class="ok">✓ ما فيه شي غريب اليوم.</div>'}
<div class="grid"><div><b>${total}</b>طلبات اليوم من ${lim.total}</div><div><b>${newToday}</b>حسابات جديدة اليوم</div><div><b>${userKeys.length}</b>حسابات استخدمت الذكاء اليوم</div><div><b>${accounts.length}</b>كل الحسابات اللي استخدمت الذكاء</div></div>
<h3>أكثر العناوين اليوم (عدد الحسابات)</h3>${list(busyIps, 'العنوان')}
<h3>أكثر الحسابات اليوم (عدد الطلبات)</h3>${list(topUsers, 'رقم الحساب')}`;
}

async function usagePage(token: string | null): Promise<Response> {
  const admin = process.env.ADMIN_TOKEN;
  if (!admin || token !== admin) return new Response('Not found', { status: 404 });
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
  const today = await todayWatch(store);
  const html = `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>استخدام الذكاء الاصطناعي</title><style>body{font-family:system-ui;margin:16px;background:#f7f5ef;color:#1d2b25}
table{border-collapse:collapse;width:100%;background:#fff}td,th{padding:8px;border-bottom:1px solid #e5e0d5;text-align:center}
th{background:#1f6f5c;color:#fff}.big{font-size:22px;font-weight:700}\n.warn{background:#fde8e4;border:2px solid #c0392b;color:#7b1d12;padding:12px;border-radius:10px;font-weight:700}.ok{background:#e4f4ec;padding:12px;border-radius:10px}.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:8px;margin:12px 0}.grid div{background:#fff;padding:10px;border-radius:10px;text-align:center}.grid b{display:block;font-size:22px}</style></head><body>
<h2>استخدام الذكاء الاصطناعي</h2>
${today}
<p class="big">تقريباً $${monthCost.toFixed(2)} آخر 30 يوم</p>
<p>تقدير تقريبي. الرقم الدقيق في console.anthropic.com ← Usage.</p>
<table><tr><th>اليوم (UTC)</th><th>حسابات</th>${KINDS.map(([, label]) => `<th>${label}</th>`).join('')}<th>التكلفة</th></tr>${rows.join('')}</table>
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
  if (body.action === 'read' && !(body.image?.base64 && /^image\/(jpeg|png)$/.test(body.image.mediaType)))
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
      return reply(200, { text, left: await spendFreeUse(gate.token) });
    }
    const count = Math.max(1, Math.min(10, Number(body.count) || 5));
    const lang = body.lang === 'en' ? 'en' : 'ar';
    const questions = await writeQuestions(key, model, body.text.slice(0, 12000), lang, count);
    return reply(200, { questions, left: await spendFreeUse(gate.token) });
  } catch (e) {
    const kind = e instanceof AiError ? e.kind : 'other';
    console.error('claude call failed:', kind);
    // The owner's credit or key problems are not the user's to fix: show them as "busy".
    return reply(kind === 'limit' ? 429 : 502, { error: kind === 'limit' ? 'limit' : 'busy' });
  }
};
