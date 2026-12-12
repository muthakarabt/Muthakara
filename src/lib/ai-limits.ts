/**
 * Free AI uses every account gets, for the app's text. The real count is enforced in the
 * database (public.ai_free_uses() in supabase/schema.sql); a test keeps the two equal.
 * 20 for now, while the first testers use the app. The owner will change it later.
 */
export const FREE_AI_USES = 20;
