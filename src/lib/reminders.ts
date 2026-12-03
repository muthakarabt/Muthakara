import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

const CHANNEL_ID = 'daily-reminder';

/**
 * Schedules a reminder at the chosen time on each of `days` (YYYY-MM-DD) only: the days with
 * something to study or review (see reminder-days.ts). Without `days`, one every day.
 * Each day gets a different encouraging message. Returns false when the user did not allow notifications.
 */
export async function scheduleDailyReminder(opts: {
  hour: number;
  minute: number;
  title: string;
  bodies: string[];
  days?: string[];
}): Promise<boolean> {
  if (Platform.OS === 'web' || !opts.bodies.length) return false;
  const current = await Notifications.getPermissionsAsync();
  let granted = current.granted;
  if (!granted && current.canAskAgain) {
    granted = (await Notifications.requestPermissionsAsync()).granted;
  }
  if (!granted) return false;

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
      name: 'Daily reminder',
      importance: AndroidImportance.DEFAULT,
    });
  }
  await Notifications.cancelAllScheduledNotificationsAsync();
  if (opts.days) {
    const now = Date.now();
    for (const day of opts.days) {
      const [y, m, d] = day.split('-').map(Number);
      const at = new Date(y, m - 1, d, opts.hour, opts.minute);
      if (at.getTime() <= now) continue;
      await Notifications.scheduleNotificationAsync({
        content: { title: opts.title, body: opts.bodies[at.getDay() % opts.bodies.length] },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL_ID },
      });
    }
    return true;
  }
  for (let weekday = 1; weekday <= 7; weekday++) {
    await Notifications.scheduleNotificationAsync({
      content: { title: opts.title, body: opts.bodies[(weekday - 1) % opts.bodies.length] },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
        weekday,
        hour: opts.hour,
        minute: opts.minute,
        channelId: CHANNEL_ID,
      },
    });
  }
  return true;
}

export async function cancelReminders(): Promise<void> {
  if (Platform.OS === 'web') return;
  await Notifications.cancelAllScheduledNotificationsAsync();
}

/**
 * One notification when a break ends, so the phone can be put away during the break.
 * Returns its id (to cancel it if the break is skipped), or null on the web / without permission.
 */
export async function scheduleBreakEnd(seconds: number, title: string, body: string): Promise<string | null> {
  if (Platform.OS === 'web' || seconds <= 0) return null;
  const { granted } = await Notifications.getPermissionsAsync();
  if (!granted) return null;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL_ID, { name: 'Daily reminder', importance: AndroidImportance.DEFAULT });
  }
  return Notifications.scheduleNotificationAsync({
    content: { title, body },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds, channelId: CHANNEL_ID },
  });
}

export async function cancelNotification(id: string | null): Promise<void> {
  if (!id || Platform.OS === 'web') return;
  await Notifications.cancelScheduledNotificationAsync(id);
}
