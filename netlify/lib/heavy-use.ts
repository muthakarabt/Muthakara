/**
 * Owner alert for heavy AI use. Read-only: it never blocks or changes what a student sees.
 *
 * Counts each account's AI calls that spend a use (reading photos, organising, questions,
 * exam points, fixes; not the meaning check or voice answers, which run line by line while
 * studying) per day and per month, and tells the owner when:
 *   - one account reaches HEAVY_AI_DAY calls in a day (default 30), or
 *   - one account reaches HEAVY_AI_NO_EXAM calls in a day (default 25) without having used
 *     the intensive review for an exam (mode "exam") in the last 14 days: a lot of AI with
 *     no exam coming is a sign of misuse rather than study.
 * Each alert goes out at most once per account per day. It names only the internal account
 * id and the counts: never a name, email or study content.
 *
 * Delivery: always on the owner's usage page (/.netlify/functions/ai?token=…, "استخدام مريب")
 * and in the function log. Also by Telegram when both are set in Netlify:
 *   TELEGRAM_BOT_TOKEN  the bot's token from @BotFather
 *   TELEGRAM_CHAT_ID    the owner's chat id with that bot
 */
import { getStore } from '@netlify/blobs';

import { note } from './watch.ts';

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;
const EXAM_RECENT_MS = 14 * 86400000;

export type Alert = 'heavy_ai' | 'heavy_ai_no_exam';

/** Which alerts are due now, given today's count (this call included). Each fires once, on the call that reaches it. */
export function dueAlerts(
  today: number,
  examRecently: boolean,
  limits: { day: number; noExam: number },
  sent: Alert[],
): Alert[] {
  const due: Alert[] = [];
  if (today >= limits.day && !sent.includes('heavy_ai')) due.push('heavy_ai');
  if (today >= limits.noExam && !examRecently && !sent.includes('heavy_ai_no_exam')) due.push('heavy_ai_no_exam');
  return due;
}

/** The alert text: internal id and counts only. */
export function alertText(alert: Alert, userId: string, today: number, month: number): string {
  const why =
    alert === 'heavy_ai'
      ? 'استخدام كثير للذكاء اليوم'
      : 'استخدام كثير للذكاء بدون استخدام المراجعة المكثفة لاختبار';
  return `⚠️ مذاكرة: ${why}\nالحساب: ${userId}\nاليوم: ${today}\nهذا الشهر: ${month}`;
}

async function telegram(text: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chat = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chat) return;
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text }),
    });
    if (!res.ok) console.error('telegram alert failed', res.status);
  } catch {
    console.error('telegram alert failed');
  }
}

/**
 * Counts one AI call for the account and alerts the owner when a threshold is reached.
 * Never throws and never blocks the request.
 */
export async function countAiUse(userId: string, kind: string): Promise<void> {
  try {
    const store = getStore('security');
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    const dayKey = `${day}/ai-user/${userId}`;
    const monthKey = `${month}/ai-user/${userId}`;
    const examKey = `exam-last/${userId}`;
    const sentKey = `${day}/alerted/${userId}`;
    const [d, m, exam, sent] = await Promise.all([
      store.get(dayKey).then((v) => Number(v) || 0),
      store.get(monthKey).then((v) => Number(v) || 0),
      store.get(examKey).then((v) => Number(v) || 0),
      store.get(sentKey, { type: 'json' }).catch(() => null),
    ]);
    const today = d + 1;
    const thisMonth = m + 1;
    const lastExam = kind === 'exam' ? now.getTime() : exam;
    const already = Array.isArray(sent) ? (sent.filter((a) => a === 'heavy_ai' || a === 'heavy_ai_no_exam') as Alert[]) : [];
    const due = dueAlerts(
      today,
      now.getTime() - lastExam < EXAM_RECENT_MS,
      { day: num('HEAVY_AI_DAY', 30), noExam: num('HEAVY_AI_NO_EXAM', 25) },
      already,
    );
    await Promise.all([
      store.set(dayKey, String(today)),
      store.set(monthKey, String(thisMonth)),
      kind === 'exam' ? store.set(examKey, String(lastExam)) : Promise.resolve(),
      due.length ? store.setJSON(sentKey, [...already, ...due]) : Promise.resolve(),
    ]);
    for (const alert of due) {
      await note(alert, userId, `today ${today}, month ${thisMonth}`);
      await telegram(alertText(alert, userId, today, thisMonth));
    }
  } catch {
    // ignore: an alert must never break the request
  }
}
