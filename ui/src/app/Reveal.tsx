import { useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { haptic } from '../lib/motion';

// The reveal, seen only by the two people in the pair. Two halves of the mark slam
// together, a vermilion seam draws down the cut and floods the disc, one shockwave
// leaves it, then the words rise out of a clip. About 1.5 s, and any click or Esc skips it.

const HIT = 0.46; // seconds until the halves touch
const EASE_OUT = [0.16, 1, 0.3, 1] as const;

function Line({ delay, children, className = '' }: { delay: number; children: React.ReactNode; className?: string }) {
  return (
    <span className={`reveal-line ${className}`}>
      <motion.span initial={{ y: '105%' }} animate={{ y: '0%' }} transition={{ delay, duration: 0.6, ease: EASE_OUT }}>
        {children}
      </motion.span>
    </span>
  );
}

export function Reveal({
  me,
  them,
  block,
  simulated = false,
  onClose,
  onOpen,
}: {
  me: string;
  them: string | null;
  block: number;
  /** Sandbox: the block number is a simulated one. */
  simulated?: boolean;
  onClose: () => void;
  /** Go to the pair's page: both profiles and both notes. */
  onOpen: (handle: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  // A modal dialog, like every sheet: focus moves to "Open your notes" once it shows, Tab and Shift+Tab stay on its
  // two buttons, Escape closes it, and focus goes back to where it was (the app finds a place if that is gone).
  useEffect(() => {
    if (!them) return;
    const back = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const t = window.setTimeout(() => haptic(28), HIT * 1000);
    const f = window.setTimeout(() => box.current?.querySelector<HTMLElement>('.reveal-btn')?.focus({ preventScroll: true }), (HIT + 0.75) * 1000);
    box.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close.current();
        return;
      }
      if (e.key !== 'Tab' || !box.current) return;
      const items = [...box.current.querySelectorAll<HTMLElement>('button:not([disabled])')];
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const at = document.activeElement;
      if (!box.current.contains(at) || at === box.current) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.clearTimeout(f);
      window.removeEventListener('keydown', onKey);
      if (back?.isConnected && (!document.activeElement || document.activeElement === document.body || box.current?.contains(document.activeElement)))
        back.focus({ preventScroll: true });
    };
  }, [them]);

  return (
    <AnimatePresence>
      {them && (
        <motion.div
          ref={box}
          tabIndex={-1}
          className="reveal"
          role="dialog"
          aria-modal="true"
          aria-label={`It's mutual with @${them}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.35 } }}
          transition={{ duration: 0.25 }}
          onClick={onClose}
        >
          <div className="reveal-inner" onClick={(e) => e.stopPropagation()}>
            <motion.div
              className="reveal-disc"
              initial={{ scale: 1 }}
              animate={{ scale: [1, 1, 1.07, 0.985, 1] }}
              transition={{ duration: 0.75, times: [0, HIT / 0.75, (HIT + 0.08) / 0.75, (HIT + 0.2) / 0.75, 1], ease: 'easeOut' }}
            >
              <svg viewBox="-130 -130 260 260" aria-hidden>
                <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: HIT, duration: 0.01 }}>
                  <motion.circle
                    r="100"
                    className="reveal-wave"
                    initial={{ scale: 1, opacity: 0.55 }}
                    animate={{ scale: 1.55, opacity: 0 }}
                    transition={{ delay: HIT + 0.04, duration: 0.8, ease: EASE_OUT }}
                  />
                </motion.g>
                <motion.path
                  d="M 0 -100 A 100 100 0 0 0 0 100 Z"
                  className="reveal-half"
                  initial={{ x: -150, rotate: -16 }}
                  animate={{ x: 0, rotate: 0 }}
                  transition={{ duration: HIT, ease: [0.55, 0, 0.9, 0.4] }}
                  style={{ transformOrigin: '-50px 0px', transformBox: 'view-box' }}
                />
                <motion.path
                  d="M 0 -100 A 100 100 0 0 1 0 100 Z"
                  className="reveal-half"
                  initial={{ x: 150, rotate: 16 }}
                  animate={{ x: 0, rotate: 0 }}
                  transition={{ duration: HIT, ease: [0.55, 0, 0.9, 0.4] }}
                  style={{ transformOrigin: '50px 0px', transformBox: 'view-box' }}
                />
                <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: HIT, duration: 0.01 }}>
                  <motion.circle
                    r="100.5"
                    className="reveal-flood"
                    initial={{ clipPath: 'inset(0 50% 0 50%)' }}
                    animate={{ clipPath: 'inset(0 0% 0 0%)' }}
                    transition={{ delay: HIT + 0.12, duration: 0.5, ease: [0.65, 0, 0.35, 1] }}
                  />
                  <motion.line
                    x1="0"
                    y1="-104"
                    x2="0"
                    y2="104"
                    className="reveal-seam"
                    initial={{ scaleY: 0, opacity: 1 }}
                    animate={{ scaleY: [0, 1, 1], opacity: [1, 1, 0] }}
                    transition={{ delay: HIT, duration: 0.6, times: [0, 0.35, 1], ease: 'easeOut' }}
                    style={{ transformOrigin: '0px 0px', transformBox: 'view-box' }}
                  />
                  <motion.line
                    x1="0"
                    y1="-100"
                    x2="0"
                    y2="100"
                    className="reveal-cut"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={{ delay: HIT + 0.55, duration: 0.4 }}
                  />
                </motion.g>
              </svg>
            </motion.div>

            <motion.span className="label reveal-meta" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: HIT + 0.3, duration: 0.4 }}>
              {simulated ? 'Simulated block' : 'Block'} #{block.toLocaleString()} · match recorded
            </motion.span>
            <h2 className="reveal-title">
              <Line delay={HIT + 0.26}>It’s mutual.</Line>
            </h2>
            <p className="reveal-pair">
              <Line delay={HIT + 0.42}>
                <span data-seal>@{me}</span>
                <span className="reveal-join" aria-hidden>
                  <i />
                  <b />
                  <i />
                </span>
                <span data-seal className="is-them">
                  @{them}
                </span>
              </Line>
            </p>
            <motion.p className="reveal-sub" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: HIT + 0.6, duration: 0.5 }}>
              You both sealed a half. Only the two of you can see this. To everyone else it is one more match id on the ledger.
            </motion.p>
            <motion.div
              className="reveal-acts"
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: HIT + 0.7, type: 'spring', stiffness: 420, damping: 26 }}
            >
              <button className="btn solid reveal-btn" onClick={() => onOpen(them)}>
                Open your notes
              </button>
              <button className="btn ghost reveal-back" onClick={onClose}>
                Back to the room
              </button>
            </motion.div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
