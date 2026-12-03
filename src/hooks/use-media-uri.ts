import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';

import { MEDIA_PREFIX, resolveMedia } from '@/lib/media-store';

/** The uri to show for a page's photo/PDF: web pages keep a reference that is read here, once shown. */
export function useMediaUri(uri: string): string {
  const db = useSQLiteContext();
  const stored = uri.startsWith(MEDIA_PREFIX);
  const [loaded, setLoaded] = useState<{ ref: string; data: string } | null>(null);
  useEffect(() => {
    if (!stored) return;
    let alive = true;
    resolveMedia(db, uri).then((data) => {
      if (alive) setLoaded({ ref: uri, data });
    });
    return () => {
      alive = false;
    };
  }, [db, uri, stored]);
  if (!stored) return uri;
  return loaded?.ref === uri ? loaded.data : '';
}
