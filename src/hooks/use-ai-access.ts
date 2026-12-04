import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { aiAccess } from '@/lib/supabase';

export type AiAccess = { subscribed: boolean; left: number };

/** Subscription and free AI uses of the signed-in account; refreshed whenever the screen opens. */
export function useAiAccess(signedIn: boolean): AiAccess | null {
  const [access, setAccess] = useState<AiAccess | null>(null);
  useFocusEffect(
    useCallback(() => {
      if (!signedIn) return;
      let alive = true;
      aiAccess().then((a) => alive && setAccess(a));
      return () => {
        alive = false;
      };
    }, [signedIn]),
  );
  return signedIn ? access : null;
}
