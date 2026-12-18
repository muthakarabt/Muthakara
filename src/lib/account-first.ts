/**
 * The first screen leads with the account (sign in), and "continue without an account" becomes
 * the quieter choice. Behind a flag while it is new: EXPO_PUBLIC_ACCOUNT_FIRST=1 at build time
 * (on in Netlify deploy previews, see netlify.toml).
 */
export function accountFirstEnabled(): boolean {
  return process.env.EXPO_PUBLIC_ACCOUNT_FIRST === '1';
}
