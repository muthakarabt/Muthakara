import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

/**
 * Web page shell. The splash (the logo alone) shows from the first paint,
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
          html, body { background: #f7f1e8; margin: 0; }
          @media (prefers-color-scheme: dark) { html, body { background: #111418; } }
          #muthakara-splash {
            position: fixed; inset: 0; display: flex; flex-direction: column;
            align-items: center; justify-content: center; gap: 16px;
            font-family: system-ui, sans-serif; color: #2f6fed; z-index: 9999;
            background: #f7f1e8;
          }
          #muthakara-splash .logo { width: 96px; height: 96px; border-radius: 22px; }
        `}</style>
      </head>
      <body>
        <div id="muthakara-splash">
          <img className="logo" src="/splash-loading.png" alt="Muthakara" width="96" height="96" />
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
