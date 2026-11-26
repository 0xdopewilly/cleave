import { useRef } from 'react';
import { animate, motion, useMotionValue, useTransform, type AnimationPlaybackControls } from 'motion/react';
import { haptic } from '../lib/motion';

// Press and hold to stamp. A ring fills as you hold; letting go early drains it.
// Holding makes sealing deliberate, because a sealed half can't be taken back.

const HOLD_MS = 950;
const R = 30;
const C = 2 * Math.PI * R;

export function HoldToStamp({ label, onStamp, disabled }: { label: string; onStamp: () => void; disabled?: boolean }) {
  const p = useMotionValue(0);
  const dash = useTransform(p, (v) => C * (1 - v));
  const scale = useTransform(p, [0, 1], [1, 0.94]);
  const ctl = useRef<AnimationPlaybackControls | null>(null);
  const done = useRef(false);

  const start = () => {
    if (disabled) return;
    done.current = false;
    ctl.current?.stop();
    ctl.current = animate(p, 1, {
      duration: (HOLD_MS / 1000) * (1 - p.get()),
      ease: 'linear',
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
    ctl.current = animate(p, 0, { duration: 0.35, ease: [0.16, 1, 0.3, 1] });
  };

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
      <svg viewBox="0 0 72 72" className="stamp-ring" aria-hidden>
        <circle cx="36" cy="36" r={R} className="stamp-ring-bg" />
        <motion.circle cx="36" cy="36" r={R} className="stamp-ring-fill" style={{ strokeDasharray: C, strokeDashoffset: dash }} />
      </svg>
      <span className="stamp-label">{label}</span>
    </motion.button>
  );
}
