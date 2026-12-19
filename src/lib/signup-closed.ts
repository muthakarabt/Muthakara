/**
 * Back from Google with a refusal because sign-up is closed (the database trigger guard_signup raises
 * "signups_closed"; Supabase passes it on as "Database error saving new user" in the address). Reads
 * the address's query and hash so the account screen can show the plain message instead of nothing.
 */
export function closedSignupFromUrl(search: string, hash: string): boolean {
  const params = new URLSearchParams(`${search.replace(/^\?/, '')}&${hash.replace(/^#/, '')}`);
  const text = `${params.get('error_description') ?? ''} ${params.get('error_code') ?? ''} ${params.get('error') ?? ''}`.toLowerCase();
  return text.includes('signups_closed') || text.includes('saving new user') || text.includes('unexpected_failure');
}
