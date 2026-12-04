/**
 * Owner alert for voice answers (speech to text). Azure's free tier gives 5 audio hours a
 * month for the whole site; when the month's use crosses STT_ALERT_SECONDS (default 12,600 =
 * 3.5 hours) the owner is told once, on the usage page and by Telegram when it is set up.
 * It only tells: it never blocks or changes what a student sees.
 */
import { telegram } from './heavy-use.ts';
import { note } from './watch.ts';

const num = (name: string, fallback: number) => Number(process.env[name]) || fallback;

/** Whether this recording is the one that crosses the threshold (so it fires once a month). */
export function voiceAlertDue(before: number, after: number, threshold: number): boolean {
  return before < threshold && after >= threshold;
}

/** "3:30" from seconds. */
export function hours(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
}

/** Checks the month's voice seconds after a recording and alerts the owner when they cross the line. */
export async function checkVoiceHours(month: string, before: number, after: number): Promise<void> {
  try {
    if (!voiceAlertDue(before, after, num('STT_ALERT_SECONDS', 12_600))) return;
    const free = 5 * 3600;
    await note('voice_hours', 'site', `${month}: used ${hours(after)} of 5:00`);
    await telegram(`🎙️ مذاكرة: الإجابة بالصوت استخدمت ${hours(after)} ساعة من 5 هذا الشهر (${month}). باقي تقريبًا ${hours(Math.max(0, free - after))}.`);
  } catch {
    // ignore: an alert must never break the request
  }
}
