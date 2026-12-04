/**
 * The "are you a person?" check (Cloudflare Turnstile) before an email sign-in code is sent,
 * at /.netlify/functions/captcha. Free, with no limit on checks.
 *
 * Why its own little page: the app's pages are cross-origin isolated (netlify.toml: the
 * browser database needs it), and that blocks Cloudflare's widget inside them. Netlify's
 * custom headers don't apply to functions, so this page loads it freely. The app opens it in
 * a small window; the page hands the one-time token back and closes:
 * - web: through a BroadcastChannel (same site, so it works across the isolated window);
 * - phone app: by returning to ?return=muthakara://... with ?token=...
 *
 * The widget's site key is public (it ships in every page), so it lives here; a Netlify
 * variable TURNSTILE_SITE_KEY overrides it. Its secret key goes only into Supabase
 * (Authentication > Bot and Abuse Protection), which checks the token when the code is requested.
 */
export const CHANNEL = 'muthakara-captcha';
const SITE_KEY = '0x4AAAAAAGfugM2fm4PAcyYy';

/** Only the app itself may receive the token. */
export function safeReturn(value: string | null): string | null {
  if (!value) return null;
  return /^(muthakara|exp|exps):\/\/[^\s"'<>]*$/.test(value) ? value : null;
}

export default async (req: Request): Promise<Response> => {
  const siteKey = process.env.TURNSTILE_SITE_KEY || SITE_KEY;
  const url = new URL(req.url);
  const ar = url.searchParams.get('lang') !== 'en';
  const back = safeReturn(url.searchParams.get('return'));
  const nonce = crypto.randomUUID().replace(/-/g, '');
  const text = ar ? 'لحظة، نتأكد إنك مو برنامج آلي…' : 'One moment, checking you are not a bot…';
  const failed = ar ? 'ما ضبط التحقق. سكّر النافذة وحاول مرة ثانية.' : "The check didn't work. Close this window and try again.";
  const html = `<!doctype html>
<html lang="${ar ? 'ar' : 'en'}" dir="${ar ? 'rtl' : 'ltr'}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ar ? 'مذاكرة' : 'Muthakara'}</title>
<style>body{font-family:system-ui,sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:90vh;gap:16px;margin:0;padding:16px;text-align:center}</style>
<script nonce="${nonce}" src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=start" async defer></script>
</head>
<body>
<p id="msg">${text}</p>
<div id="box"></div>
<script nonce="${nonce}">
var back = ${JSON.stringify(back)};
function done(token) {
  if (back) { location.href = back + (back.indexOf('?') < 0 ? '?' : '&') + 'token=' + encodeURIComponent(token); return; }
  try { var ch = new BroadcastChannel(${JSON.stringify(CHANNEL)}); ch.postMessage({ token: token }); ch.close(); } catch (e) {}
  setTimeout(function () { window.close(); }, 150);
}
function start() {
  turnstile.render('#box', {
    sitekey: ${JSON.stringify(siteKey)},
    language: ${JSON.stringify(ar ? 'ar' : 'en')},
    callback: done,
    'error-callback': function () { document.getElementById('msg').textContent = ${JSON.stringify(failed)}; },
  });
}
</script>
</body>
</html>`;
  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': `default-src 'none'; script-src 'nonce-${nonce}' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; connect-src https://challenges.cloudflare.com; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`,
    },
  });
};
