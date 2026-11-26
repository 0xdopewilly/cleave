import { navigate } from '../lib/router';
import { scrollToHash } from '../components/Nav';

// Moves between docs pages without the site-wide View Transition: the shell
// (nav, sidebar, contents) stays put and only the article changes. Links that
// leave the docs go through the router as usual.

type LenisLike = { scrollTo: (t: number | Element, o?: object) => void; stop: () => void; start: () => void };
export const lenis = () => (window as unknown as { __lenis?: LenisLike }).__lenis;

export function docsGo(to: string) {
  const url = new URL(to, window.location.origin);
  if (!url.pathname.startsWith('/docs')) {
    navigate(to);
    return;
  }
  const samePage = url.pathname === window.location.pathname;
  if (!samePage) {
    window.history.pushState({}, '', url.pathname + url.hash);
    window.dispatchEvent(new PopStateEvent('popstate'));
  } else if (url.hash) {
    window.history.replaceState({}, '', url.hash);
  }
  if (url.hash) {
    // Let the new article render, then glide to the section.
    window.setTimeout(() => scrollToHash(url.hash), samePage ? 0 : 60);
  } else {
    const l = lenis();
    if (l) l.scrollTo(0, { immediate: true, force: true });
    else window.scrollTo(0, 0);
  }
}

export function slugify(s: string) {
  return s
    .toLowerCase()
    .replace(/[`'’"()·,.:?/]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

/** A plain-text version of React children, for ids. */
export function textOf(node: unknown): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (typeof node === 'object' && 'props' in (node as object)) return textOf((node as { props: { children?: unknown } }).props.children);
  return '';
}

/** Locks page scroll (and Lenis) while an overlay is open. */
export function lockScroll(on: boolean) {
  document.documentElement.classList.toggle('docs-lock', on);
  const l = lenis();
  if (on) l?.stop();
  else l?.start();
}
