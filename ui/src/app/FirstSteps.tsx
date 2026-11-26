import { AnimatePresence, motion } from 'motion/react';
import type { EngineView } from './engine/types';
import { EASE_OUT } from '../lib/motion';

// "Your first match": four steps that tick themselves off from the room's real state,
// so a newcomer always knows what to do next and why.

export function FirstSteps({ view, isLive, onDismiss }: { view: EngineView; isLive: boolean; onDismiss: () => void }) {
  const noticed = view.sealedForMe > 0;
  const sealed = view.directory.some((d) => d.youSealed) || view.matches.length > 0;
  const matched = view.matches.length > 0;
  const steps = [
    { done: true, t: 'Take a seat', d: `You’re @${view.me}. Your key lives on this device only.` },
    {
      done: noticed,
      t: noticed ? `${view.sealedForMe} ${view.sealedForMe === 1 ? 'person has' : 'people have'} sealed for you` : 'Get noticed',
      d: noticed
        ? 'Cleave can count them. It can’t say who, and neither can anyone else.'
        : isLive
          ? 'Share your handle. When someone seals for you, this count goes up and nothing else.'
          : 'Give the room a moment. When someone seals for you, you’ll see a count and nothing else.',
    },
    {
      done: sealed,
      t: 'Seal for someone you’d want',
      d: sealed ? 'Sealed. They see a count, never you.' : 'Press Seal next to a name and hold. It uses one of your 8 halves and can’t be undone.',
    },
    {
      done: matched,
      t: matched ? `It’s mutual with @${view.matches[0]}` : 'Find out if it fits',
      d: matched ? 'You both sealed, so only the two of you can see it.' : 'If they sealed for you too, you both see it. If not, nobody ever knows you asked.',
    },
  ];
  const current = steps.findIndex((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;

  return (
    <section className="card first" aria-label="Your first match">
      <div className="first-head">
        <div>
          <span className="label">Your first match</span>
          <p className="first-progress mono">
            {doneCount} of {steps.length}
          </p>
        </div>
        <span className="first-bar" aria-hidden>
          <motion.i initial={false} animate={{ scaleX: doneCount / steps.length }} transition={{ type: 'spring', stiffness: 160, damping: 24 }} />
        </span>
        <button className="first-x" onClick={onDismiss} aria-label="Hide the guide">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      <ol className="first-list">
        {steps.map((s, i) => (
          <li key={i} className={`first-step${s.done ? ' is-done' : ''}${i === current ? ' is-current' : ''}${matched && i === 3 ? ' is-mutual' : ''}`}>
            <span className="first-dot" aria-hidden>
              <AnimatePresence mode="popLayout" initial={false}>
                {s.done ? (
                  <motion.svg key="ok" viewBox="0 0 16 16" width="11" height="11" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 620, damping: 24 }}>
                    <path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                  </motion.svg>
                ) : (
                  <motion.span key="n" className="mono" exit={{ opacity: 0 }}>
                    {i + 1}
                  </motion.span>
                )}
              </AnimatePresence>
            </span>
            <div>
              <p className="first-t">{s.t}</p>
              <AnimatePresence initial={false}>
                {(i === current || (s.done && i === doneCount - 1)) && (
                  <motion.p
                    className="first-d"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.4, ease: EASE_OUT }}
                  >
                    {s.d}
                  </motion.p>
                )}
              </AnimatePresence>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
