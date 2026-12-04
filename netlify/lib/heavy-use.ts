/**
 * Owner alert for heavy AI use. Read-only: it never blocks or changes what a student sees.
 *
 * Counts each account's AI calls that spend a use (reading photos, organising, questions,
 * exam points, fixes; not the meaning check or voice answers, which run line by line while
 * studying) per day and per month, and tells the owner when one account reaches
 * HEAVY_AI_DAY calls in a day (default 30). It goes out at most once per account per day. It names only the internal account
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

/** Whether the alert is due now: today's count (this call included) reached the threshold and none went out today. */
export function alertDue(today: number, threshold: number, sentToday: boolean): boolean {
  return today >= threshold && !sentToday;
}

/** The alert text: internal id and counts only. */
export function alertText(userId: string, today: number, month: number): string {
  return `⚠️ مذاكرة: استخدام كثير للذكاء اليوم\nالحساب: ${userId}\nاليوم: ${today}\nهذا الشهر: ${month}`;
}

/** Sends the owner a Telegram message when TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set. */
export async function telegram(text: string): Promise<void> {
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
export async function countAiUse(userId: string): Promise<void> {
  try {
    const store = getStore('security');
    const now = new Date();
    const day = now.toISOString().slice(0, 10);
    const month = day.slice(0, 7);
    const dayKey = `${day}/ai-user/${userId}`;
    const monthKey = `${month}/ai-user/${userId}`;
    const sentKey = `${day}/alerted/${userId}`;
    const [d, m, sent] = await Promise.all([
      store.get(dayKey).then((v) => Number(v) || 0),
      store.get(monthKey).then((v) => Number(v) || 0),
      store.get(sentKey),
    ]);
    const today = d + 1;
    const thisMonth = m + 1;
    const due = alertDue(today, num('HEAVY_AI_DAY', 30), sent != null);
    await Promise.all([
      store.set(dayKey, String(today)),
      store.set(monthKey, String(thisMonth)),
      due ? store.set(sentKey, '1') : Promise.resolve(),
    ]);
    if (due) {
      await note('heavy_ai', userId, `today ${today}, month ${thisMonth}`);
      await telegram(alertText(userId, today, thisMonth));
    }
  } catch {
    // ignore: an alert must never break the request
  }
}
