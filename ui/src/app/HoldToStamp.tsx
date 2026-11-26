import { useRef } from 'react';
import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from 'motion/react';
import { haptic } from '../lib/motion';

// Press and hold to seal. Ink fills the pill from the left while you hold; the label
// under the ink flips colour, so the fill reads as one surface. Letting go early drains it.
// Holding makes sealing deliberate, because a sealed half can't be taken back.

const HOLD_MS = 950;

export function HoldToStamp({ label, onStamp, disabled }: { label: string; onStamp: () => void; disabled?: boolean }) {
  const p = useMotionValue(0);
  const clip = useTransform(p, (v) => `inset(0 ${(1 - v) * 100}% 0 0 round 999px)`);
  const scale = useTransform(p, [0, 1], [1, 0.975]);
  const ctl = useRef<AnimationPlaybackControls | null>(null);
  const done = useRef(false);

  const start = () => {
    if (disabled) return;
    done.current = false;
    ctl.current?.stop();
    ctl.current = animate(p, 1, {
      duration: (HOLD_MS / 1000) * (1 - p.get()),
      ease: [0.4, 0, 0.6, 1],
      onComplete: () => {
        done.current = true;
        haptic(22);
        onStamp();
      },
    });
  };
  const cancel = () => {
    if (done.current) return;
    ctl.current?.stop();
    ctl.current = animate(p, 0, { duration: 0.4, ease: [0.16, 1, 0.3, 1] });
  };

  const body = (
    <>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden className="stamp-glyph">
        <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
        <path d="M7.4 1.75a6.25 6.25 0 0 0 0 12.5z" fill="currentColor" />
      </svg>
      <span>{label}</span>
    </>
  );

  return (
    <motion.button
      type="button"
      className="stamp-btn"
      disabled={disabled}
      style={{ scale }}
      onPointerDown={(e) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        start();
      }}
      onPointerUp={cancel}
      onPointerCancel={cancel}
      onPointerLeave={cancel}
      onKeyDown={(e) => {
        if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === ' ' || e.key === 'Enter') cancel();
      }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span className="stamp-base">{body}</span>
      <motion.span className="stamp-fill" style={{ clipPath: clip }} aria-hidden>
        {body}
      </motion.span>
    </motion.button>
  );
}
