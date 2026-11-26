import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

// Day / Night. The boot script in index.html sets <html data-theme> before first paint
// (saved choice, else the system setting), so there is never a flash of the wrong theme.
// Switching runs a View Transition that grows the new theme as a circle out of the toggle.

export type Theme = 'light' | 'dark';
const KEY = 'cleave-theme';
const listeners = new Set<() => void>();

function read(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function apply(t: Theme) {
  const root = document.documentElement;
  root.dataset.theme = t;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', t === 'dark' ? '#09090a' : '#f4f4f1');
  listeners.forEach((l) => l());
}

// Follow the system until the person picks a theme here.
const mq = window.matchMedia('(prefers-color-scheme: dark)');
mq.addEventListener('change', (e) => {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(KEY);
  } catch {
    /* storage blocked */
  }
  if (!saved) apply(e.matches ? 'dark' : 'light');
});

export function setTheme(next: Theme, origin?: { x: number; y: number }) {
  if (next === read()) return;
  try {
    localStorage.setItem(KEY, next);
  } catch {
    /* storage blocked: the choice lasts for this visit */
  }
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!doc.startViewTransition || reduce || !origin) {
    apply(next);
    return;
  }
  const root = document.documentElement;
  root.classList.add('theme-vt');
  const vt = doc.startViewTransition(() => flushSync(() => apply(next)));
  const { x, y } = origin;
  const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  vt.ready
    .then(() => {
      root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: 720, easing: 'cubic-bezier(0.65, 0, 0.35, 1)', pseudoElement: '::view-transition-new(root)' },
      );
    })
    .catch(() => {});
  vt.finished.finally(() => root.classList.remove('theme-vt'));
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    read,
  );
}
