// PostToolUse hook: run ESLint --fix on the one .ts/.tsx/.js file that was just edited.
// Problems ESLint cannot fix are shown to Claude (exit 2) so it fixes them now, not in CI.
import { spawnSync } from 'node:child_process';

let raw = '';
process.stdin.on('data', (c) => (raw += c));
process.stdin.on('end', () => {
  let file = '';
  try {
    file = JSON.parse(raw).tool_input?.file_path ?? '';
  } catch {
    process.exit(0);
  }
  if (!/\.(tsx?|m?js)$/.test(file) || /node_modules|[\\/]dist[\\/]/.test(file)) process.exit(0);
  const r = spawnSync('npx', ['--no-install', 'eslint', '--fix', file], {
    encoding: 'utf8',
    shell: process.platform === 'win32',
    timeout: 60_000,
  });
  if (r.error) process.exit(0); // eslint not installed yet: skip quietly
  if (r.status === 1) {
    process.stderr.write(`ESLint found problems in ${file}:\n${r.stdout}${r.stderr}`);
    process.exit(2);
  }
  process.exit(0);
});
