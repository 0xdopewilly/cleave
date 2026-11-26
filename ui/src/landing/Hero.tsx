import { useCallback, useRef, useState } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { Chirograph, type ChiroState } from '../components/Chirograph';
import { Scramble } from '../lib/Scramble';
import { EASE_OUT } from '../lib/motion';
import { navigate } from '../lib/router';
import { scrollToHash } from '../components/Nav';
import './hero.css';

function Line({ children, i, italic = false }: { children: string; i: number; italic?: boolean }) {
  return (
    <span className="hero-line">
      <motion.span
        className={italic ? 'serif-italic' : undefined}
        initial={{ y: '108%' }}
        animate={{ y: '0%' }}
        transition={{ delay: 0.18 + i * 0.09, duration: 1.15, ease: EASE_OUT }}
      >
        {children}
      </motion.span>
    </span>
  );
}

const CAPTION: Record<ChiroState, string> = {
  apart: 'Their half: not present.',
  mutual: 'It’s mutual.',
  unrequited: 'Unrequited. Stored as a commitment. Revealed to: nobody.',
};

export function Hero() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [oneSided, setOneSided] = useState(false);
  const [state, setState] = useState<ChiroState>('apart');
  const onState = useCallback((s: ChiroState) => setState(s), []);
  const cue = useTransform(scrollYProgress, [0, 0.46], [0, 1], { clamp: true });
  const cueOpacity = useTransform(scrollYProgress, [0.4, 0.55], [1, 0]);

  return (
    <section ref={ref} className="hero" aria-label="Cleave">
      <div className="hero-sticky">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <p className="label hero-meta">
              <Scramble text="CLEAVE, v. — TO SPLIT APART · TO CLING TOGETHER" duration={1100} delay={150} />
            </p>
            <h1 className="hero-title">
              <Line i={0}>Shoot your shot.</Line>
              <Line i={1} italic>
                If it isn’t mutual,
              </Line>
              <Line i={2} italic>
                nobody ever knows.
              </Line>
            </h1>
            <motion.p
              className="hero-sub"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.62, duration: 1, ease: EASE_OUT }}
            >
              Double-blind matching for jobs, co-founders and deals. Seal your half. If they never seal theirs, nothing happens, ever.
              Not even the chain knows who you picked.
            </motion.p>
            <motion.div
              className="hero-ctas"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.74, duration: 1, ease: EASE_OUT }}
            >
              <a
                className="btn solid"
                href="/app"
                onClick={(e) => {
                  e.preventDefault();
                  navigate('/app');
                }}
              >
                <span className="roll">
                  <span>Seal a signal</span>
                  <span aria-hidden>Seal a signal</span>
                </span>
                <span className="arrow">→</span>
              </a>
              <a
                className="btn"
                href="#how"
                onClick={(e) => {
                  e.preventDefault();
                  scrollToHash('#how');
                }}
              >
                <span className="roll">
                  <span>Read the protocol</span>
                  <span aria-hidden>Read the protocol</span>
                </span>
              </a>
            </motion.div>
          </div>

          <motion.figure
            className="hero-fig"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.35, duration: 1.2, ease: EASE_OUT }}
          >
            <Chirograph progress={scrollYProgress} oneSided={oneSided} onState={onState} />
            <figcaption className="hero-caption">
              <span className="label">Fig. 1 — The chirograph</span>
              <Scramble
                as="span"
                text={CAPTION[state]}
                className={`hero-caption-state is-${state}`}
                duration={600}
                set="abcdefghijklmnopqrstuvwxyz"
              />
              <button type="button" className="hero-toggle" aria-pressed={oneSided} onClick={() => setOneSided((v) => !v)}>
                <span className="hero-toggle-box" aria-hidden>
                  {oneSided ? '■' : '□'}
                </span>
                <span className="label">Make it one-sided</span>
              </button>
            </figcaption>
          </motion.figure>
        </div>

        <motion.div className="hero-cue" style={{ opacity: cueOpacity }} aria-hidden>
          <span className="label">Scroll to bring their half</span>
          <span className="hero-cue-track">
            <motion.span className="hero-cue-fill" style={{ scaleX: cue }} />
          </span>
        </motion.div>
      </div>
    </section>
  );
}
