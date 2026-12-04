// PreToolUse hook: stop edits to files that must not be changed by hand.
// Exit code 2 blocks the edit and shows the reason to Claude.
let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let file = '';
  try {
    file = JSON.parse(raw).tool_input?.file_path ?? '';
  } catch {
    process.exit(0);
  }
  const p = file.replace(/\\/g, '/');
  const rules = [
    [/(^|\/)\.env[^/]*$/, 'Secret env files are never edited. Set variables in Netlify or Supabase instead.'],
    [/(^|\/)package-lock\.json$/, 'Change dependencies with `npx expo install <pkg>`, not by editing the lock file.'],
    [/(^|\/)(ios|android)\//, 'ios/ and android/ are generated. Configure native behaviour in app.json or a config plugin.'],
    [/(^|\/)public\/ocr\//, 'public/ocr is copied by scripts/copy-ocr-assets.js on install. Change the script instead.'],
  ];
  for (const [re, why] of rules) {
    if (re.test(p)) {
      process.stderr.write(`Blocked edit to ${file}: ${why}\n`);
      process.exit(2);
    }
  }
  process.exit(0);
});
