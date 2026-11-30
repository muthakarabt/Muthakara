/**
 * The Supabase project that stores accounts and backups. Both values are meant
 * to be public (the publishable key only works together with the database's
 * row-level security), so they can live in the code. Netlify can override them
 * with EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_KEY.
 * Kept in its own file so the site's server functions can use it too.
 */
export const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || 'https://rlybcqjvjewhffykmfau.supabase.co';
export const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_KEY || 'sb_publishable_v_S5GzEUYU8TL6JD5rKX5Q_f518sKRz';
