import { useSyncExternalStore } from 'react';

/** A touch-first device (a phone or tablet): no Lace there, since Lace is a desktop browser extension. */
export const touchFirst = (): boolean => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

/** Subscribe to a media query. Re-renders only when it flips. */
export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(query);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
  );
}
