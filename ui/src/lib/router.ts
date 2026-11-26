import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

// A tiny router: pushState plus the View Transitions API, so route changes
// cross-fade natively on the compositor. Where the API is missing it navigates instantly.

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

window.addEventListener('popstate', emit);

export function navigate(to: string) {
  const url = new URL(to, window.location.origin);
  const samePath = url.pathname === window.location.pathname;
  const apply = () => {
    window.history.pushState({}, '', url.pathname + url.search + url.hash);
    flushSync(emit);
    if (!url.hash) window.scrollTo(0, 0);
  };
  if (samePath && url.hash) {
    window.history.pushState({}, '', url.hash);
    document.querySelector(url.hash)?.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (doc.startViewTransition && !reduce) doc.startViewTransition(apply);
  else apply();
}

export function usePath(): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => window.location.pathname,
  );
}
