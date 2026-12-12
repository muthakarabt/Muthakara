// Makes the hash for the daily-limit password. Run:  node scripts/hash-limit-password.mjs
// Type the password when asked (it is not shown, not saved, not sent anywhere), then put the
// printed line in Netlify as the variable LIMIT_PASSWORD_HASH (mark it secret). Never share the password.
import { pbkdf2Sync, randomBytes } from 'node:crypto';

process.stdout.write('Password (hidden): ');
const stdin = process.stdin;
stdin.setRawMode?.(true);
stdin.resume();
stdin.setEncoding('utf8');
let pw = '';
stdin.on('data', (ch) => {
  for (const c of ch) {
    if (c === '\r' || c === '\n' || c === '\u0004') {
      stdin.setRawMode?.(false);
      stdin.pause();
      if (pw.length < 10) {
        console.log('\nToo short: use at least 10 characters.');
        process.exit(1);
      }
      const salt = randomBytes(16);
      const hash = pbkdf2Sync(pw, salt, 310000, 32, 'sha256').toString('hex');
      console.log('\nLIMIT_PASSWORD_HASH=pbkdf2$' + salt.toString('hex') + '$' + hash);
      process.exit(0);
    } else if (c === '\u0003') process.exit(1);
    else if (c === '\u007f') pw = pw.slice(0, -1);
    else pw += c;
  }
});
