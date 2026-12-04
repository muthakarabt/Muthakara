/**
 * The "are you a person?" check before an email sign-in code is sent (Cloudflare Turnstile,
 * page in netlify/functions/captcha.mts). Off until EXPO_PUBLIC_TURNSTILE_SITE_KEY is set;
 * Supabase must only require it after the app sends it.
 *
 * The check runs in a small window of its own: the app's pages are cross-origin isolated,
 * which keeps Cloudflare's widget from loading inside them.
 */
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

const SITE_KEY = process.env.EXPO_PUBLIC_TURNSTILE_SITE_KEY ?? '';
const CHANNEL = 'muthakara-captcha';
/** A person needs a few seconds at most; past this the window was probably closed. */
const WAIT_MS = 120_000;

const PAGE =
  Platform.OS === 'web'
    ? '/.netlify/functions/captcha'
    : (process.env.EXPO_PUBLIC_AI_URL ?? '').replace(/\/claude$/, '/captcha');

export const captchaOn = SITE_KEY !== '' && PAGE !== '';

export class CaptchaError extends Error {
  constructor(public code: 'blocked' | 'closed') {
    super(code);
  }
}

/**
 * Opens the check and resolves with its one-time token. On the web it must be called straight
 * from the button press (before any await), or the browser blocks the window.
 */
export function getCaptchaToken(lang: 'ar' | 'en'): Promise<string> {
  if (Platform.OS !== 'web') return nativeToken(lang);
  const channel = new BroadcastChannel(CHANNEL);
  const win = window.open(`${PAGE}?lang=${lang}`, 'muthakara-captcha', 'popup,width=420,height=520');
  if (!win) {
    channel.close();
    return Promise.reject(new CaptchaError('blocked'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      channel.close();
      reject(new CaptchaError('closed'));
    }, WAIT_MS);
    channel.onmessage = (event: MessageEvent<{ token?: unknown }>) => {
      if (typeof event.data?.token !== 'string') return;
      clearTimeout(timer);
      channel.close();
      resolve(event.data.token);
    };
  });
}

async function nativeToken(lang: 'ar' | 'en'): Promise<string> {
  const back = Linking.createURL('captcha');
  const result = await WebBrowser.openAuthSessionAsync(`${PAGE}?lang=${lang}&return=${encodeURIComponent(back)}`, back);
  const token = result.type === 'success' ? Linking.parse(result.url).queryParams?.token : undefined;
  if (typeof token !== 'string') throw new CaptchaError('closed');
  return token;
}
