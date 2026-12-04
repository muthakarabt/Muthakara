/**
 * Muthakara Pro, the monthly subscription after the 5 free AI uses, sold through Polar.
 * The checkout link is public. reference_id carries the account's id, so the payment webhook
 * (netlify/functions/polar-webhook.mts) knows whose subscription it is.
 */
export const POLAR_CHECKOUT = 'https://buy.polar.sh/polar_cl_3Mi4dvBtyrQLm4rpkejsgudEA2COZ61Jy15aa0euEUN';

/** The checkout link for one account. */
export function checkoutUrl(userId: string, email?: string | null): string {
  const url = new URL(POLAR_CHECKOUT);
  url.searchParams.set('reference_id', userId);
  if (email) url.searchParams.set('customer_email', email);
  return url.toString();
}
