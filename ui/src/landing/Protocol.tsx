import { useRef, useState } from 'react';
import { motion, useMotionValueEvent, useScroll, useTransform } from 'motion/react';
import { InkText } from '../components/InkText';
import { EASE_OUT } from '../lib/motion';
import { seamGeometry } from '../lib/seam';

const PROSE =
  'Every room where people choose each other has the same flaw: whoever moves first gives something away. The engineer who tells a rival company she is open has told her boss’s competitor. The founder who asks a fund for a term sheet has signalled that he needs one. The friend you would love to start a company with never says so, because a no would cost the friendship. So nobody asks, and good matches die in silence.';

const PROSE_2 =
  'Mutual removes the cost of asking. You seal your half. It sits on a public chain, yet nobody can read it, including the person you sealed it for. If they never seal theirs, nothing happens: no notification, no record anyone can read, no awkward silence. If they do, the halves fit, and only the two of you can tell.';

const STEPS = [
  {
    n: '01',
    title: 'Seal',
    body: 'Pick someone from the directory and stamp your half. Your device proves you are a verified member without saying which one, and drops an envelope that only they can find.',
    foot: 'Membership proof · one-time envelope · slot nullifier',
  },
  {
    n: '02',
    title: 'Silence',
    body: 'They can see that someone sealed a half for them. Not who. If they never answer, that is where it ends, forever. Not even the contract knows.',
    foot: 'The target learns a count, never a name',
  },
  {
    n: '03',
    title: 'Match',
    body: 'If they seal theirs for you, the halves fit. One proof records the match, and only the two of you can recognise it. Then you talk.',
    foot: 'Response + confirm · match id H(5, s)',
  },
];

const BOX = { x0: 10, y0: 10, x1: 390, y1: 250 };
const geo = seamGeometry('41d7c0e2b95a3f86d1c47e20aa', BOX, 7, [6, 18]);

function StepFigure({ step }: { step: number }) {
  const theirs = step === 0 ? 220 : step === 1 ? 120 : 0;
  return (
    <svg viewBox="0 0 400 270" className="step-fig" aria-hidden>
      <path d={geo.right} className="chiro-ghost" style={{ opacity: step === 2 ? 0 : 0.35 }} />
      <path d={geo.left} className="step-paper" />
      <path d={geo.left} className="chiro-edge" />
      <motion.g
        animate={{ x: theirs, opacity: step === 0 ? 0 : 1, rotate: step === 2 ? 0 : 3 }}
        transition={{ duration: 0.9, ease: EASE_OUT }}
        style={{ transformBox: 'view-box', transformOrigin: '300px 130px' }}
      >
        <path d={geo.right} className="step-paper step-paper-r" />
        <path d={geo.right} className="chiro-edge" />
      </motion.g>
      <motion.path
        d={geo.seam}
        className="chiro-seam"
        initial={false}
        animate={{ pathLength: step === 2 ? 1 : 0, opacity: step === 2 ? 1 : 0 }}
        transition={{ duration: 0.7, ease: EASE_OUT, delay: step === 2 ? 0.45 : 0 }}
      />
      <text x="24" y="40" className="step-fig-label">
        YOU
      </text>
      <motion.text x="376" y="40" className="step-fig-label" textAnchor="end" animate={{ opacity: step === 2 ? 1 : 0 }}>
        THEM
      </motion.text>
      <text x="200" y="266" className="step-fig-status" textAnchor="middle">
        {step === 0 ? 'SEALED · UNREADABLE' : step === 1 ? 'SOMEONE SEALED A HALF FOR THEM' : 'MUTUAL'}
      </text>
    </svg>
  );
}

export function Protocol() {
  const stepsRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({ target: stepsRef, offset: ['start 0.6', 'end 0.6'] });
  const [step, setStep] = useState(0);
  useMotionValueEvent(scrollYProgress, 'change', (v) => setStep(v < 0.34 ? 0 : v < 0.67 ? 1 : 2));
  const bar = useTransform(scrollYProgress, [0, 1], [0, 1]);

  return (
    <>
      <section className="section" id="why">
        <div className="wrap prose-grid">
          <div className="prose-aside">
            <span className="label">§ 01</span>
            <h2 className="prose-title">
              Asking first <em>costs you.</em>
            </h2>
          </div>
          <div className="prose-body">
            <InkText text={PROSE} className="prose-ink" />
            <InkText text={PROSE_2} className="prose-ink" />
            <ol className="footnotes-inline">
              <li>
                <span className="mono">¹</span> On Midnight, a transaction’s contents can be zero-knowledge proofs and commitments. The chain
                checks the rules without learning the inputs.
              </li>
              <li>
                <span className="mono">²</span> Mutual tells a member how many sealed halves are addressed to them, never by whom.
              </li>
            </ol>
          </div>
        </div>
      </section>

      <hr className="rule wrap-rule" />

      <section className="section steps-section" id="how">
        <div className="wrap">
          <div className="section-head">
            <span className="label">§ 02 — How it works</span>
            <h2>
              Three moves. <em>Nothing in between.</em>
            </h2>
          </div>
          <div className="steps" ref={stepsRef}>
            <div className="steps-sticky">
              <div className="steps-figure">
                <StepFigure step={step} />
                <div className="steps-progress">
                  <motion.span style={{ scaleY: bar }} />
                </div>
              </div>
            </div>
            <ol className="steps-list">
              {STEPS.map((s, i) => (
                <li key={s.n} className={`step${i === step ? ' is-active' : ''}`}>
                  <span className="step-n mono">{s.n}</span>
                  <h3 className="step-title">{s.title}</h3>
                  <p className="step-body">{s.body}</p>
                  <p className="label step-foot">{s.foot}</p>
                  <div className="step-mobile-fig">
                    <StepFigure step={i} />
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </>
  );
}
