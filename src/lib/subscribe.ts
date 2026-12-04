/** Opens Polar's checkout for Muthakara Pro (see checkout-link.ts). */
import { Linking } from 'react-native';

import { checkoutUrl } from './checkout-link';
import { supabase } from './supabase';

/** Opens the checkout for the signed-in account. Returns false when nobody is signed in. */
export async function openCheckout(): Promise<boolean> {
  if (!supabase) return false;
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user || user.is_anonymous) return false;
  await Linking.openURL(checkoutUrl(user.id, user.email));
  return true;
}
