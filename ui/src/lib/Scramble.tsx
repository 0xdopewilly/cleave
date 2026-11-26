import { createElement, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { prefersReducedMotion } from './motion';

export const HEX = '0123456789abcdef';
export const GLYPHS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789#%&*+=/<>';

function randomFrom(set: string): string {
  return set[(Math.random() * set.length) | 0]!;
}

export function noise(length: number, set = HEX): string {
  let s = '';
  for (let i = 0; i < length; i++) s += randomFrom(set);
  return s;
}

/**
 * Resolves the text of `el` from noise into `target`, settling left to right.
 * It writes textContent straight to the node at about 40fps, so there are no
 * React renders per frame. Returns a cancel function.
 */
export function scrambleInto(
  el: Element,
  target: string,
  { duration = 900, delay = 0, set = GLYPHS, from }: { duration?: number; delay?: number; set?: string; from?: string } = {},
): () => void {
  if (prefersReducedMotion()) {
    el.textContent = target;
    return () => {};
  }
  const start = performance.now() + delay;
  const len = Math.max(target.length, from?.length ?? 0);
  const settleAt = Array.from({ length: len }, (_, i) => (i / Math.max(1, len)) * duration * 0.75 + Math.random() * duration * 0.25);
  let raf = 0;
  let last = 0;
  const tick = (now: number) => {
    if (now - last >= 24) {
      last = now;
      const t = now - start;
      let out = '';
      for (let i = 0; i < len; i++) {
        const ch = target[i] ?? '';
        if (t >= settleAt[i]!) out += ch;
        else if (ch === ' ' || ch === ' ') out += ch;
        else if (t < 0 && from) out += from[i] ?? '';
        else out += randomFrom(set);
      }
      el.textContent = out;
      if (t >= duration) {
        el.textContent = target;
        return;
      }
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(raf);
}

type Props = {
  text: string;
  as?: string;
  /** Start resolving. Before it starts, the element shows noise of the same length. */
  play?: boolean;
  duration?: number;
  delay?: number;
  set?: string;
  className?: string;
  style?: CSSProperties;
  seal?: boolean;
  children?: ReactNode;
  [attr: string]: unknown;
};

/** Text that resolves out of noise. When `text` changes, it re-scrambles into the new value. */
export function Scramble({ text, as = 'span', play = true, duration, delay, set, className, style, seal, ...rest }: Props) {
  const ref = useRef<Element | null>(null);
  const shown = useRef<string>('');

  useLayoutEffect(() => {
    if (ref.current && !shown.current) {
      ref.current.textContent = prefersReducedMotion() ? text : noise(text.length, set ?? GLYPHS).replace(/./g, (c, i) => (text[i] === ' ' ? ' ' : c));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!play || !ref.current) return;
    const cancel = scrambleInto(ref.current, text, { duration, delay, set, from: shown.current || undefined });
    shown.current = text;
    return cancel;
  }, [text, play, duration, delay, set]);

  return createElement(as, {
    ref,
    className,
    style,
    'aria-label': text,
    'data-seal': seal ? '' : undefined,
    ...rest,
  });
}
