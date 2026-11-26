import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { motion, useMotionValueEvent, useSpring, useTransform, cubicBezier, type MotionValue } from 'motion/react';
import { seamGeometry } from '../lib/seam';
import { HEX, noise, scrambleInto } from '../lib/Scramble';
import { haptic, prefersReducedMotion } from '../lib/motion';
import './chirograph.css';

// Fig. 1: the chirograph. Two halves of one card, cut along a seam derived from
// a commitment. Scroll brings their half in; the teeth lock; the seam inks
// vermilion. In one-sided mode their half never arrives.

const BOX = { x0: 24, y0: 44, x1: 1176, y1: 616 };
const SEED = '9f3a51c2e07b48d6a1f0c39e5b2d7a84c61e0f93b7d2a5c8e4f1b06d39a7c2e5';
const LOCK_AT = 0.46;
// It approaches steadily, then decelerates hard into the lock, like paper drawn by hand into register.
const easeInk = cubicBezier(0.45, 0.05, 0.2, 1);

export type ChiroState = 'apart' | 'mutual' | 'unrequited';

type Props = {
  progress: MotionValue<number>;
  oneSided: boolean;
  onState?: (s: ChiroState) => void;
};

/** A row of hex that keeps re-encrypting while sealed and settles once resolved. */
function useCipher(ref: RefObject<SVGTextElement | null>, final: string, live: boolean) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (prefersReducedMotion()) {
      el.textContent = final;
      return;
    }
    if (!live) return scrambleInto(el, final, { duration: 700, set: HEX });
    el.textContent = noise(final.length, HEX);
    const id = window.setInterval(() => {
      const s = (el.textContent ?? '').split('');
      for (let k = 0; k < 3; k++) s[(Math.random() * s.length) | 0] = HEX[(Math.random() * 16) | 0]!;
      el.textContent = s.join('');
    }, 90);
    return () => window.clearInterval(id);
  }, [ref, final, live]);
}

function Marks({ xs, y }: { xs: number[]; y: number[] }) {
  return (
    <g className="chiro-marks">
      {xs.map((x) =>
        y.map((yy) => (
          <g key={`${x}-${yy}`} transform={`translate(${x} ${yy})`}>
            <circle r="6" />
            <line x1="-11" x2="11" />
            <line y1="-11" y2="11" />
          </g>
        )),
      )}
    </g>
  );
}

export function Chirograph({ progress, oneSided, onState }: Props) {
  const geo = useMemo(() => seamGeometry(SEED, BOX, 12, [12, 36]), []);
  const reduced = useMemo(prefersReducedMotion, []);

  // A light spring over the scroll position. Lenis already smooths the wheel,
  // and this removes the remaining steps on trackpads and touch.
  const smooth = useSpring(progress, { stiffness: 210, damping: 34, restDelta: 0.0004 });
  const x = useTransform(smooth, [0, LOCK_AT], [460, 0], { clamp: true, ease: easeInk });
  const rotate = useTransform(smooth, [0, LOCK_AT], [4, 0], { clamp: true, ease: easeInk });
  const halfOpacity = useTransform(smooth, [0, 0.05], [0, 1], { clamp: true });
  const ghostOpacity = useTransform(smooth, [0, 0.28, LOCK_AT - 0.02], [0.32, 0.26, 0], { clamp: true });

  const [locked, setLocked] = useState(reduced);
  const lockedRef = useRef(locked);
  useMotionValueEvent(smooth, 'change', (v) => {
    if (reduced) return;
    const next = v >= LOCK_AT - 0.004;
    if (next !== lockedRef.current) {
      lockedRef.current = next;
      setLocked(next);
      if (next) haptic(14);
    }
  });

  const state: ChiroState = oneSided ? 'unrequited' : locked ? 'mutual' : 'apart';
  useEffect(() => onState?.(state), [state, onState]);

  const hashA = useRef<SVGTextElement>(null);
  const hashB = useRef<SVGTextElement>(null);
  const status = useRef<SVGTextElement>(null);
  useCipher(hashA, '0x9f3a51c2e07b48d6a1f0c39e', state !== 'mutual');
  useCipher(hashB, '0x41d7c0e2b95a3f86d1c47e20', state !== 'mutual');

  useEffect(() => {
    if (!status.current) return;
    const text = state === 'mutual' ? 'MUTUAL · RECORDED' : state === 'unrequited' ? 'UNREQUITED · REVEALED TO NOBODY' : 'AWAITING COUNTERPART';
    return scrambleInto(status.current, text, { duration: 650 });
  }, [state]);

  const halfMotion = reduced ? {} : { x, rotate, opacity: halfOpacity };

  return (
    <svg
      className={`chiro is-${state}`}
      viewBox="0 0 1200 660"
      role="img"
      aria-label={
        state === 'mutual'
          ? 'Two halves of a card locked together along a jagged seam. It is mutual.'
          : state === 'unrequited'
            ? 'One half of a card. The other half never arrives. Nothing is revealed.'
            : 'One half of a card waiting for its counterpart.'
      }
    >
      <defs>
        <clipPath id="chiro-clip-l">
          <path d={geo.left} />
        </clipPath>
        <clipPath id="chiro-clip-r">
          <path d={geo.right} />
        </clipPath>
      </defs>

      {/* Their half as a ghost outline, where it would sit. */}
      <motion.path
        d={geo.right}
        className="chiro-ghost"
        style={reduced ? { opacity: 0 } : { opacity: oneSided ? 0.32 : ghostOpacity }}
      />
      <motion.text
        x="880"
        y="338"
        className="chiro-ghost-label"
        style={reduced ? { opacity: 0 } : { opacity: oneSided ? 0.7 : ghostOpacity }}
      >
        THEIR HALF — NOT PRESENT
      </motion.text>

      <motion.g
        className="chiro-card"
        animate={state === 'mutual' && !reduced ? { scale: [1, 0.986, 1] } : { scale: 1 }}
        transition={{ duration: 0.42, ease: [0.2, 0.9, 0.1, 1] }}
        style={{ transformOrigin: '600px 330px' }}
      >
        {/* Your half */}
        <g className={`chiro-half chiro-half-l${oneSided ? ' is-sealed-deep' : ''}`}>
          <path d={geo.left} className="chiro-paper" />
          <g clipPath="url(#chiro-clip-l)">
            <text x="600" y="452" className="chiro-word">
              MUTUAL
            </text>
            <text x="64" y="96" className="chiro-small chiro-strong">
              PARTY A
            </text>
            <text x="64" y="124" className="chiro-small">
              HALF 1 OF 2 · SEALED
            </text>
            <text ref={hashA} x="64" y="170" className="chiro-small chiro-hash" />
            <text x="64" y="594" className="chiro-small">
              ENVELOPE · H(1, e·pk)
            </text>
          </g>
          <path d={geo.left} className="chiro-edge" />
          <Marks xs={[BOX.x0]} y={[BOX.y0 - 22, BOX.y1 + 22]} />
          <Marks xs={[600]} y={[BOX.y0 - 22]} />
        </g>

        {/* Their half */}
        <motion.g
          className="chiro-half chiro-half-r"
          style={halfMotion}
          animate={oneSided ? { opacity: 0, x: 520 } : undefined}
          transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
        >
          <path d={geo.right} className="chiro-paper chiro-paper-r" />
          <g clipPath="url(#chiro-clip-r)">
            <text x="600" y="452" className="chiro-word">
              MUTUAL
            </text>
            <text x="1136" y="96" className="chiro-small chiro-strong chiro-end">
              PARTY B
            </text>
            <text x="1136" y="124" className="chiro-small chiro-end">
              HALF 2 OF 2 · SEALED
            </text>
            <text ref={hashB} x="1136" y="170" className="chiro-small chiro-hash chiro-end" />
            <text x="1136" y="594" className="chiro-small chiro-end">
              RESPONSE · H(2, sk·E, s)
            </text>
          </g>
          <path d={geo.right} className="chiro-edge" />
          <Marks xs={[BOX.x1]} y={[BOX.y0 - 22, BOX.y1 + 22]} />
          <Marks xs={[600]} y={[BOX.y0 - 22]} />
        </motion.g>

        {/* The seam, inked when both halves are present. */}
        <motion.path
          d={geo.seam}
          className="chiro-seam"
          initial={false}
          animate={{ pathLength: state === 'mutual' ? 1 : 0, opacity: state === 'mutual' ? 1 : 0 }}
          transition={{ pathLength: { duration: 0.62, ease: [0.16, 1, 0.3, 1] }, opacity: { duration: 0.2 } }}
        />
      </motion.g>

      <text ref={status} x="600" y="652" className="chiro-status" />
    </svg>
  );
}
