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
