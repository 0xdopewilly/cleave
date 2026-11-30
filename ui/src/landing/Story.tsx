import { ROOM_NAME } from '../../../src/room-public';
import { useEffect, useRef, useState } from 'react';
import {
  AnimatePresence,
  animate,
  motion,
  useInView,
  useMotionValue,
  useMotionValueEvent,
  useScroll,
  useTransform,
  type MotionValue,
} from 'motion/react';
import { Mark } from '../components/Brand';
import { EASE_OUT, haptic } from '../lib/motion';
import { useMedia } from '../lib/media';

// "How it works" as a product demo. On desktop the section pins and scroll drives the app panel through
// the three moves: the hold ring fills with your scroll, the view flips to the other person, the halves close.
// On phones each move gets its own panel that plays once when it comes into view.

const STEPS = [
  {
    k: 'Seal',
    title: 'Seal your half.',
    body: 'Pick someone and hold to seal. Your device proves you’re a verified member without saying which one, then drops an envelope only they can find.',
    tags: ['Membership proof', 'One-time envelope', 'Slot nullifier'],
  },
  {
    k: 'Silence',
    title: 'They see a count. Never a name.',
    body: 'Their client finds envelopes addressed to them and learns how many. That’s all. If they never seal back, nothing else ever happens, to anyone.',
    tags: ['Stealth tags', 'Unlinkable', 'Nothing to leak'],
  },
  {
    k: 'Match',
    title: 'If they seal too, it fits.',
    body: 'When they seal for you, their move answers yours. Your client proves it wrote the envelope and records a match id that only the two of you can recognise.',
    tags: ['Respond', 'Confirm', 'Match id'],
  },
];

export function Story() {
  const desktop = useMedia('(min-width: 1000px)');
  return desktop ? <PinnedStory /> : <StackedStory />;
}

function StoryHead() {
  return (
    <div className="story-head">
      <span className="eyebrow">
        <span className="n">01</span> How it works
      </span>
      <h2 className="h2">
        Three moves. <span className="dim">Nothing leaks in between.</span>
      </h2>
    </div>
  );
}

function PinnedStory() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, 'change', (p) => setStep(p < 0.35 ? 0 : p < 0.68 ? 1 : 2));
  const p0 = useTransform(scrollYProgress, [0.04, 0.26], [0, 1], { clamp: true });
  const p1 = useTransform(scrollYProgress, [0.37, 0.6], [0, 1], { clamp: true });
  const p2 = useTransform(scrollYProgress, [0.7, 0.9], [0, 1], { clamp: true });
  const rail = useTransform(scrollYProgress, [0, 0.95], [0, 1], { clamp: true });

  const jump = (i: number) => {
    const el = ref.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    const span = el.offsetHeight - window.innerHeight;
    const target = top + span * [0.2, 0.52, 0.86][i];
    const lenis = (window as unknown as { __lenis?: { scrollTo: (y: number, o?: object) => void } }).__lenis;
    if (lenis) lenis.scrollTo(target, { duration: 1.2 });
    else window.scrollTo({ top: target, behavior: 'smooth' });
  };

  return (
    <section className="story is-pinned" id="how" ref={ref}>
      <div className="story-sticky">
        <div className="wrap story-grid">
          <div className="story-left">
            <StoryHead />
            <ol className="steps">
              <motion.span className="steps-rail" style={{ scaleY: rail }} aria-hidden />
              {STEPS.map((s, i) => (
                <li key={s.k} className={`step${i === step ? ' is-active' : ''}${i < step ? ' is-done' : ''}`}>
                  <button type="button" className="step-head" onClick={() => jump(i)}>
                    <span className="step-n mono">0{i + 1}</span>
                    <span className="step-title">{s.title}</span>
                  </button>
                  <AnimatePresence initial={false}>
                    {i === step && (
                      <motion.div
                        className="step-more"
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.55, ease: EASE_OUT }}
                      >
                        <p>{s.body}</p>
                        <ul className="tags">
                          {s.tags.map((t) => (
                            <li key={t} className="mono">
                              {t}
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              ))}
            </ol>
          </div>
          <Panel step={step} p={[p0, p1, p2]} />
        </div>
      </div>
    </section>
  );
}

function StackedStory() {
  return (
    <section className="story is-stacked section" id="how">
      <div className="wrap">
        <StoryHead />
        {STEPS.map((s, i) => (
          <StackedStep key={s.k} i={i} />
        ))}
      </div>
    </section>
  );
}

function StackedStep({ i }: { i: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -25% 0px' });
  const p = useMotionValue(0);
  useEffect(() => {
    if (!inView) return;
    const c = animate(p, 1, { duration: 2.2, ease: [0.45, 0, 0.2, 1], delay: 0.3 });
    return () => c.stop();
  }, [inView, p]);
  const s = STEPS[i];
  const ps = [p, p, p];
  return (
    <div className="stacked-step" ref={ref}>
      <div className="stacked-text">
        <span className="step-n mono">0{i + 1}</span>
        <h3 className="h3">{s.title}</h3>
        <p>{s.body}</p>
        <ul className="tags">
          {s.tags.map((t) => (
            <li key={t} className="mono">
              {t}
            </li>
          ))}
        </ul>
      </div>
      <Panel step={i} p={ps} />
    </div>
  );
}

/* ---------------------------------------------------------------- panel */

const MEMBERS = [
  { h: 'acme', n: 'Acme Robotics', r: 'Platform team, hiring' },
  { h: 'quietledger', n: 'Quietledger', r: 'Team of 4, hiring' },
  { h: 'helena', n: 'Helena', r: 'Angel investor' },
  { h: 'carol', n: 'Carol', r: 'Product designer' },
];

const VIEWER = ['@you', '@acme', '@you'];

/** The open room's member count on Preview: the 24-person cast, the founder's seat and one hidden test seat (EVIDENCE.md). */
const ROOM_MEMBERS = 26;

function Panel({ step, p }: { step: number; p: MotionValue<number>[] }) {
  return (
    <div className="panel" data-step={step}>
      <div className="panel-bar">
        <span className="panel-room">
          <Mark size={15} /> {ROOM_NAME} <span className="dim">· {ROOM_MEMBERS} members</span>
        </span>
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={VIEWER[step]}
            className="panel-viewer mono"
            initial={{ y: 14, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -14, opacity: 0 }}
            transition={{ duration: 0.4, ease: EASE_OUT }}
          >
            as {VIEWER[step]}
          </motion.span>
        </AnimatePresence>
      </div>
      <div className="panel-body">
        <AnimatePresence mode="popLayout" initial={false}>
          {step === 0 && <SealView key="seal" p={p[0]} />}
          {step === 1 && <SilenceView key="silence" p={p[1]} />}
          {step === 2 && <MatchView key="match" p={p[2]} />}
        </AnimatePresence>
      </div>
      <Ledger step={step} p={p} />
    </div>
  );
}

const viewMotion = {
  initial: { opacity: 0, y: 26 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.6, ease: EASE_OUT } },
  exit: { opacity: 0, y: -18, transition: { duration: 0.3, ease: [0.65, 0, 0.35, 1] as const } },
};

function useThreshold(p: MotionValue<number>, at: number) {
  const [on, setOn] = useState(p.get() >= at);
  useMotionValueEvent(p, 'change', (v) => setOn(v >= at));
  return on;
}

function SealView({ p }: { p: MotionValue<number> }) {
  const sealed = useThreshold(p, 0.999);
  const ring = useTransform(p, [0.12, 1], [0, 1], { clamp: true });
  const pressing = useTransform(p, (v) => (v > 0.1 && v < 0.999 ? 0.9 : 1));
  useEffect(() => {
    if (sealed) haptic(12);
  }, [sealed]);
  return (
    <motion.div className="view" {...viewMotion}>
      <div className="search mono">
        <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
          <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
        Find a member
      </div>
      <ul className="members">
        {MEMBERS.map((m, i) => (
          <li key={m.h} className={`member${i === 0 ? ' is-target' : ''}`}>
            <span className="avatar">{m.n[0]}</span>
            <span className="who">
              <b>@{m.h}</b>
              <span>{m.r}</span>
            </span>
            {i === 0 ? (
              <motion.span className={`seal-btn${sealed ? ' is-sealed' : ''}`} style={{ scale: pressing }}>
                <svg viewBox="0 0 36 36" className="ring" aria-hidden>
                  <circle cx="18" cy="18" r="16" className="ring-bg" />
                  <motion.circle cx="18" cy="18" r="16" className="ring-fg" style={{ pathLength: ring }} />
                </svg>
                <AnimatePresence mode="popLayout" initial={false}>
                  <motion.span
                    key={sealed ? 'y' : 'n'}
                    initial={{ y: 10, opacity: 0 }}
                    animate={{ y: 0, opacity: 1 }}
                    exit={{ y: -10, opacity: 0 }}
                    transition={{ duration: 0.3, ease: EASE_OUT }}
                  >
                    {sealed ? 'Sealed' : 'Hold to seal'}
                  </motion.span>
                </AnimatePresence>
              </motion.span>
            ) : (
              <span className="seal-btn is-idle">Seal</span>
            )}
          </li>
        ))}
      </ul>
      <div className="slots">
        <span className="label">Your slots</span>
        <span className="slot-row">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className={`slot${i === 0 && sealed ? ' is-spent' : ''}`} />
          ))}
        </span>
        <span className="mono dim">{sealed ? '7' : '8'} left</span>
      </div>
    </motion.div>
  );
}

function SilenceView({ p }: { p: MotionValue<number> }) {
  const two = useThreshold(p, 0.35);
  return (
    <motion.div className="view view-silence" {...viewMotion}>
      <span className="label">Your inbox</span>
      <div className="count">
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.span
            key={two ? 2 : 1}
            className="count-n"
            initial={{ y: '60%', opacity: 0 }}
            animate={{ y: '0%', opacity: 1 }}
            exit={{ y: '-60%', opacity: 0 }}
            transition={{ duration: 0.5, ease: EASE_OUT }}
          >
            {two ? 2 : 1}
          </motion.span>
        </AnimatePresence>
        <span className="count-t">
          {two ? 'people have' : 'person has'} sealed
          <br />a half for you.
        </span>
      </div>
      <div className="unknowns">
        {[0, 1].map((i) => (
          <motion.div
            key={i}
            className="unknown"
            initial={false}
            animate={{ opacity: i === 1 && !two ? 0.25 : 1, scale: i === 1 && !two ? 0.96 : 1 }}
            transition={{ duration: 0.5, ease: EASE_OUT }}
          >
            <span className="avatar is-unknown">?</span>
            <span className="bar" />
            <span className="bar short" />
          </motion.div>
        ))}
      </div>
      <p className="view-note">Not who. Seal for someone, and if it’s one of them, you’ll both know.</p>
    </motion.div>
  );
}

function MatchView({ p }: { p: MotionValue<number> }) {
  const close = useTransform(p, [0.05, 0.6], [1, 0], { clamp: true });
  const lx = useTransform(close, (c) => -46 * c);
  const rx = useTransform(close, (c) => 46 * c);
  const fit = useThreshold(p, 0.6);
  useEffect(() => {
    if (fit) haptic(18);
  }, [fit]);
  return (
    <motion.div className="view view-match" {...viewMotion}>
      <div className={`halves${fit ? ' is-fit' : ''}`}>
        <motion.span className="half l" style={{ x: lx }} />
        <motion.span className="half r" style={{ x: rx }} />
        <span className="halves-seam" />
      </div>
      <div className="fit-text">
        <AnimatePresence mode="wait" initial={false}>
          {fit ? (
            <motion.div key="fit" initial={{ clipPath: 'inset(0 100% 0 0)' }} animate={{ clipPath: 'inset(0 0% 0 0)' }} transition={{ duration: 0.7, ease: EASE_OUT }}>
              <span className="fit-title">It’s mutual.</span>
              <span className="fit-pair mono">
                @you <i /> @acme
              </span>
            </motion.div>
          ) : (
            <motion.div key="wait" exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
              <span className="fit-title dim">@acme sealed back…</span>
              <span className="fit-pair mono dim">your client is checking the answer</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/* ---------------------------------------------------------------- ledger */

const LEDGER: { step: number; at: number; op: string; k: string; v: string }[] = [
  { step: 0, at: 0.999, op: '+', k: 'envelope', v: '0x7c1e…a4f2' },
  { step: 0, at: 0.999, op: '+', k: 'inbox tag', v: '0x2b90…11cd' },
  { step: 0, at: 0.999, op: '+', k: 'nullifiers', v: 'slot 0x91d3… · pair 0x0a77…' },
  { step: 1, at: 0, op: '·', k: 'names on chain', v: 'none' },
  { step: 1, at: 0.35, op: '+', k: 'envelope', v: '0xd04f…7be1' },
  { step: 1, at: 0.35, op: '·', k: 'linkable to a member', v: 'no' },
  { step: 2, at: 0.2, op: '+', k: 'response', v: '0x4f18…e930' },
  { step: 2, at: 0.6, op: '+', k: 'match id', v: '0x5ea1…08bc' },
  { step: 2, at: 0.6, op: '·', k: 'who matched', v: 'only the pair can tell' },
];

function Ledger({ step, p }: { step: number; p: MotionValue<number>[] }) {
  const [v, setV] = useState(0);
  useMotionValueEvent(p[step], 'change', setV);
  useEffect(() => setV(p[step].get()), [step, p]);
  const rows = LEDGER.filter((r) => r.step === step && v >= r.at);
  return (
    <div className="ledger">
      <span className="label ledger-h">
        <span>On chain</span>
        <span>Midnight Preview</span>
      </span>
      <ul>
        <AnimatePresence initial={false} mode="popLayout">
          {rows.length === 0 && (
            <motion.li key={`empty-${step}`} className="ledger-row is-empty mono" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              waiting for a transaction…
            </motion.li>
          )}
          {rows.map((r) => (
            <motion.li
              key={`${r.step}-${r.k}-${r.v}`}
              layout
              className="ledger-row mono"
              initial={{ opacity: 0, x: -10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.45, ease: EASE_OUT }}
            >
              <span className={`op${r.op === '+' ? ' is-add' : ''}`}>{r.op}</span>
              <span className="k">{r.k}</span>
              <span className="v">{r.v}</span>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}
