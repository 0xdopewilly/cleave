import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// Small pieces the app shares: rolling counters, initials avatars and the half-disc status glyph.

/** A number that rolls to its new value inside a clipped line. */
export function Roll({ value, className = '' }: { value: number | string; className?: string }) {
  return (
    <span className={`roll-num ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{ y: '100%' }}
          animate={{ y: '0%' }}
          exit={{ y: '-100%' }}
          transition={{ duration: 0.55, ease: EASE_OUT }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Initials in a disc. Mutual members get the vermilion ring. */
export function Avatar({ handle, mutual = false, size = 34 }: { handle: string; mutual?: boolean; size?: number }) {
  return (
    <span className={`app-ava${mutual ? ' is-mutual' : ''}`} style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden data-seal>
      {handle.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** The mark as a status glyph: half a disc = you sealed a half; a whole vermilion disc = mutual. */
export function HalfGlyph({ state }: { state: 'half' | 'mutual' }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={`half-glyph is-${state}`} aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M7.4 1.75a6.25 6.25 0 0 0 0 12.5z" fill="currentColor" />
      {state === 'mutual' && <path d="M8.6 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />}
    </svg>
  );
}
