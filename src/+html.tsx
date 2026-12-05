import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Web page shell. The splash (logo and loading mark) shows from the first paint,
 * before the JavaScript loads, and is removed once the app has loaded.
 */
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ar" dir="rtl">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        <style>{`
          html, body { background: #ffffff; margin: 0; }
          @media (prefers-color-scheme: dark) { html, body { background: #111418; } }
          #muthakara-splash {
            position: fixed; inset: 0; display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 16px;
            font-family: system-ui, sans-serif; color: #2f6fed; z-index: 9999;
            background: inherit;
          }
          #muthakara-splash .logo { font-size: 40px; font-weight: 700; }
          #muthakara-splash .spin {
            width: 28px; height: 28px; border-radius: 50%;
            border: 3px solid currentColor; border-right-color: transparent;
            animation: muthakara-spin 0.8s linear infinite;
          }
          @keyframes muthakara-spin { to { transform: rotate(360deg); } }
        `}</style>
      </head>
      <body>
        <div id="muthakara-splash">
          <div className="logo">مذاكرة</div>
          <div className="spin" />
        </div>
        {children}
        <script
          dangerouslySetInnerHTML={{
            __html: `window.addEventListener('load',function(){var s=document.getElementById('muthakara-splash');if(s){s.style.transition='opacity .2s';s.style.opacity='0';setTimeout(function(){s.remove()},220);}});`,
          }}
        />
      </body>
    </html>
  );
}
