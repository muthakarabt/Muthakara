/**
 * Netlify never uploads folders named "node_modules", but `expo export` puts the fonts,
 * the icon font and the SQLite engine under dist/assets/node_modules. Without them the
 * web app stays on a blank page. This moves that folder to dist/assets/vendor and
 * rewrites every path that points at it. Runs after `expo export` in the Netlify build.
 */
const fs = require('fs');
const path = require('path');

const dist = path.join(__dirname, '..', process.argv[2] || 'dist');
const from = path.join(dist, 'assets', 'node_modules');
const to = path.join(dist, 'assets', 'vendor');

if (!fs.existsSync(from)) {
  console.log('fix-web-assets: nothing to move');
  process.exit(0);
}
fs.rmSync(to, { recursive: true, force: true });
fs.renameSync(from, to);

let changed = 0;
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(file);
    else if (/\.(js|html|css|json)$/.test(entry.name)) {
      const text = fs.readFileSync(file, 'utf8');
      if (text.includes('/assets/node_modules/')) {
        fs.writeFileSync(file, text.split('/assets/node_modules/').join('/assets/vendor/'));
        changed++;
      }
    }
  }
};
walk(dist);
console.log(`fix-web-assets: moved assets/node_modules to assets/vendor, updated ${changed} files`);

/**
 * Adds the loading screen to every page. Expo drops its own scripts when a custom HTML
 * shell is used in static output, so the shell is added here instead, after the export.
 * The logo shows at once, and it is removed when the app has drawn its first screen
 * (or after 8 seconds, so it never stays forever).
 */
const SPLASH_HEAD = `<style>
html, body { background: #f4f1e5; margin: 0; }
@media (prefers-color-scheme: dark) { html, body { background: #111418; } }
#muthakara-splash { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; background: #f4f1e5; z-index: 9999; transition: opacity .25s; }
#muthakara-splash img { width: 160px; height: 160px; }
</style>`;
const SPLASH_BODY = `<div id="muthakara-splash"><img src="/splash-loading.png" alt="Muthakara" /></div>`;
// After a new release, the page still asks for the old JS files, which no longer exist.
// Reload once (remembered for the tab) so the student gets the new version instead of an error.
const RELOAD_SCRIPT = `<script>(function(){var K='muthakara-chunk-reload';function again(){if(sessionStorage.getItem(K))return;sessionStorage.setItem(K,'1');location.reload();}window.addEventListener('error',function(e){var t=e.target;if(t&&t.tagName==='SCRIPT'&&t.src)again();},true);window.addEventListener('unhandledrejection',function(e){var m=String((e.reason&&e.reason.message)||e.reason||'');if(/dynamically imported module|Loading chunk|ChunkLoadError/i.test(m))again();});})();</script>`;
const SPLASH_SCRIPT = `<script>(function(){var s=document.getElementById('muthakara-splash');if(!s)return;var t0=Date.now();function done(){s.style.opacity='0';setTimeout(function(){s.remove()},260);}var iv=setInterval(function(){var r=document.getElementById('root');if((r&&r.innerText&&r.innerText.trim().length>0)||Date.now()-t0>8000){clearInterval(iv);done();}},100);})();</script>`;

const addSplash = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) addSplash(file);
    else if (entry.name.endsWith('.html') && !entry.name.startsWith('+')) {
      const html = fs.readFileSync(file, 'utf8');
      if (html.includes('id="muthakara-splash"') || !html.includes('<div id="root"')) continue;
      const out = html
        .replace('</head>', `${SPLASH_HEAD}</head>`)
        .replace('<div id="root"', `${SPLASH_BODY}<div id="root"`)
        .replace('</body>', `${RELOAD_SCRIPT}${SPLASH_SCRIPT}</body>`);
      fs.writeFileSync(file, out);
    }
  }
};
addSplash(dist);
console.log('fix-web-assets: loading screen added to pages');
