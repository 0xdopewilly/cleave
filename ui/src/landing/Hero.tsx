import { useEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useMotionValueEvent, useScroll, useSpring, useTransform, type MotionValue } from 'motion/react';
import { useBlockHeight } from '../lib/stats';
import { follow } from '../components/Nav';
import { Arrow } from '../components/Brand';
import { EASE_OUT, haptic, prefersReducedMotion } from '../lib/motion';

const LINES = [
  { t: 'Shoot your shot.', dim: false },
  { t: 'If it isn’t mutual,', dim: true },
  { t: 'nobody ever knows.', dim: true },
];

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const chipRef = useRef<HTMLDivElement>(null);
  // The chip's block height is one small indexer query, polled only while the chip is on screen.
  const { status, block } = useBlockHeight(chipRef);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end start'] });

  const go = (href: string) => (e: React.MouseEvent) => {
    e.preventDefault();
    follow(href);
  };

  return (
    <section className="hero" ref={ref}>
      <div className="wrap hero-grid">
        <motion.div className="hero-chip" ref={chipRef} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE_OUT, delay: 0.05 }}>
          <a className="chip" href="/app?mode=live" onClick={go('/app?mode=live')}>
            <span className={`pulse-dot${status === 'live' ? '' : ' is-idle'}`} />
            {status === 'live' && block ? (
              <>
                Live on Midnight Preview <span className="dim">· block {block.toLocaleString()}</span>
              </>
            ) : (
              'Live on Midnight Preview'
            )}
          </a>
        </motion.div>

        <h1 className="display hero-h1" aria-label="Shoot your shot. If it isn’t mutual, nobody ever knows.">
          {LINES.map((l, i) => (
            <span className="line" key={i} aria-hidden>
              <motion.span
                className={l.dim ? 'dim' : undefined}
                initial={{ y: '108%' }}
                animate={{ y: '0%' }}
                transition={{ duration: 1.15, ease: EASE_OUT, delay: 0.12 + i * 0.09 }}
              >
                {l.t}
              </motion.span>
            </span>
          ))}
        </h1>

        <div className="hero-side">
          {/* Visible from the first paint (it is the page's largest text block, so its paint is the LCP): it only rises into place. */}
          <motion.p className="lead" initial={{ y: 14 }} animate={{ y: 0 }} transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.2 }}>
            Cleave is double-blind matching on Midnight. Seal half a signal for someone. If they never seal theirs, it stays sealed for good. If they do, the
            halves fit, and only the two of you can tell.
          </motion.p>
          <motion.div className="hero-ctas" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.9, ease: EASE_OUT, delay: 0.55 }}>
            <a href="/app" className="btn solid lg" onClick={go('/app')}>
              Launch app <Arrow />
            </a>
            <a href="/docs" className="btn lg" onClick={go('/docs')}>
              Read the docs
            </a>
            <a href="https://youtu.be/IZ3ViNP6Efk" className="btn lg" target="_blank" rel="noreferrer">
              Watch the film <span className="dim">5 min</span>
            </a>
          </motion.div>
        </div>
      </div>

      <CleaveWord progress={scrollYProgress} />
    </section>
  );
}

/**
 * The wordmark, cut along its middle. The halves start apart and lock together as the hero scrolls away;
 * the moment they meet, a vermilion seam runs the length of the cut. Everything here is transform and
 * opacity on two layers, so it stays on the compositor.
 */
function CleaveWord({ progress }: { progress: MotionValue<number> }) {
  const reduce = prefersReducedMotion();
  const intro = useMotionValue(reduce ? 1 : 3.2);
  const lockRaw = useTransform(progress, [0.04, 0.42], [0, 1], { clamp: true });
  const lock = useSpring(lockRaw, { stiffness: 260, damping: 32, mass: 0.6 });
  const [locked, setLocked] = useState(false);
  const seamRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (reduce) return;
    const c = animate(intro, 1, { duration: 1.6, ease: [0.16, 1, 0.3, 1], delay: 0.25 });
    return () => c.stop();
  }, [intro, reduce]);

  // Offsets in em of the wordmark: the halves slide sideways and part a hair vertically.
  const topX = useTransform([intro, lock] as MotionValue<number>[], ([i, l]: number[]) => `${-0.11 * i * (1 - l)}em`);
  const botX = useTransform([intro, lock] as MotionValue<number>[], ([i, l]: number[]) => `${0.11 * i * (1 - l)}em`);
  const topY = useTransform(lock, (l) => `${-0.018 * (1 - l)}em`);
  const botY = useTransform(lock, (l) => `${0.018 * (1 - l)}em`);
  const cutOpacity = useTransform(lock, [0.85, 1], [1, 0]);

  useMotionValueEvent(lockRaw, 'change', (v) => {
    if (v >= 0.995 && !locked) {
      setLocked(true);
      haptic(10);
      const el = seamRef.current;
      if (el && !reduce) {
        el.animate(
          [
            { transform: 'scaleX(0)', opacity: 1 },
            { transform: 'scaleX(1)', opacity: 1, offset: 0.55 },
            { transform: 'scaleX(1)', opacity: 0 },
          ],
          { duration: 1100, easing: 'cubic-bezier(0.65, 0, 0.35, 1)' },
        );
      }
    } else if (v < 0.9 && locked) setLocked(false);
  });

  return (
    <div className={`cw${locked ? ' is-locked' : ''}`} aria-hidden>
      <div className="cw-stage">
        <motion.span className="cw-half cw-top" style={{ x: topX, y: topY }}>
          Cleave
        </motion.span>
        <motion.span className="cw-half cw-bot" style={{ x: botX, y: botY }}>
          Cleave
        </motion.span>
        <motion.span className="cw-cut" style={{ opacity: cutOpacity }} />
        <span className="cw-seam" ref={seamRef} />
      </div>
    </div>
  );
}
