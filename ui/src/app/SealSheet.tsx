import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, type PanInfo } from 'motion/react';
import { HoldToStamp } from './HoldToStamp';
import { Avatar } from './bits';
import { EASE_OUT } from '../lib/motion';
import type { DirectoryRow, SealStage } from './engine/types';
import { TxStage } from './Since';

type Phase = 'ready' | SealStage | 'done' | 'error';

const STAGES: { k: SealStage; t: string; d: string }[] = [
  { k: 'prove', t: 'Proving membership', d: 'You are in the tree. Which leaf stays private.' },
  { k: 'submit', t: 'Sealing the envelope', d: 'A one-time key only they can open.' },
  { k: 'filed', t: 'Filed', d: 'Two nullifiers spent. Your name is not in them.' },
  { k: 'sync', t: 'Checking for a fit', d: 'A match lands only if they sealed for you.' },
];

function randomHex(bytes: number) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
}

function useNarrow() {
  const q = '(max-width: 720px)';
  const [narrow, setNarrow] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setNarrow(m.matches);
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return narrow;
}

export function SealSheet({
  target,
  slotsLeft,
  onClose,
  onSeal,
  live,
}: {
  target: DirectoryRow | null;
  slotsLeft: number;
  onClose: () => void;
  onSeal: (t: string, stage: (s: SealStage) => void) => Promise<{ mutualWith?: string }>;
  /** Live only: what Lace and the proof server are doing right now. */
  live?: { stage?: string; since?: number };
}) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [err, setErr] = useState('');
  const narrow = useNarrow();
  const envelope = useMemo(() => randomHex(12), [target?.handle]);

  useEffect(() => {
    if (target) {
      setPhase('ready');
      setErr('');
    }
  }, [target]);

  const stageIdx = STAGES.findIndex((s) => s.k === phase);
  const working = stageIdx >= 0;

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !working && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, working, onClose]);

  const stamp = async () => {
    if (!target) return;
    try {
      const r = await onSeal(target.handle, (s) => setPhase(s));
      if (r.mutualWith) onClose();
      else setPhase('done');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
      setPhase('error');
    }
  };

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (!working && (info.offset.y > 110 || info.velocity.y > 600)) onClose();
  };

  return (
    <AnimatePresence>
      {target && (
        <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }} onClick={() => !working && onClose()}>
          <motion.div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Seal a half for @${target.handle}`}
            initial={narrow ? { y: '100%' } : { opacity: 0, y: 28, scale: 0.97 }}
            animate={narrow ? { y: '0%' } : { opacity: 1, y: 0, scale: 1 }}
            exit={narrow ? { y: '100%', transition: { duration: 0.35, ease: [0.65, 0, 0.35, 1] } } : { opacity: 0, y: 16, scale: 0.98, transition: { duration: 0.22 } }}
            transition={narrow ? { duration: 0.55, ease: EASE_OUT } : { type: 'spring', stiffness: 380, damping: 32 }}
            drag={narrow && !working ? 'y' : false}
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.6 }}
            onDragEnd={onDragEnd}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-grab" aria-hidden />
            <div className="sheet-head">
              <span className="label">Seal one half</span>
              <button className="sheet-x" onClick={onClose} disabled={working} aria-label="Close">
                <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
                  <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </svg>
              </button>
            </div>

            <div className="sheet-target">
              <Avatar handle={target.handle} size={48} />
              <div>
                <h3 className="sheet-title">
                  For <span data-seal>@{target.handle}</span>
                </h3>
                <p className="sheet-sub">
                  {target.role} · {target.org}
                </p>
              </div>
            </div>

            <div className="sheet-split">
              <div className="sheet-col">
                <span className="label">Goes on chain</span>
                <ul className="sheet-list mono">
                  <li>
                    <span>envelope</span>
                    <span className="sheet-hash">0x{envelope}…</span>
                  </li>
                  <li>
                    <span>nullifiers</span>
                    <span>slot + pair</span>
                  </li>
                  <li>
                    <span>responses</span>
                    <span>4, padded</span>
                  </li>
                  <li>
                    <span>proof</span>
                    <span>membership</span>
                  </li>
                </ul>
              </div>
              <div className="sheet-col is-private">
                <span className="label">Stays on this device</span>
                <ul className="sheet-list mono">
                  <li>
                    <span>who</span>
                    <span data-seal>@{target.handle}</span>
                  </li>
                  <li>
                    <span>you</span>
                    <span>member key</span>
                  </li>
                  <li>
                    <span>one-time key</span>
                    <span>e</span>
                  </li>
                  <li>
                    <span>slot used</span>
                    <span>private</span>
                  </li>
                </ul>
              </div>
            </div>

            <AnimatePresence mode="wait" initial={false}>
              {phase === 'ready' && (
                <motion.div key="ready" className="sheet-action" exit={{ opacity: 0, transition: { duration: 0.15 } }}>
                  <HoldToStamp label={slotsLeft === 0 ? 'No halves left' : 'Hold to seal'} onStamp={stamp} disabled={slotsLeft === 0} />
                  <p className="sheet-note">
                    {slotsLeft === 0
                      ? 'All eight of your halves are sealed.'
                      : `It can’t be taken back. ${slotsLeft} of 8 halves left. If they never seal theirs, nothing ever happens.`}
                  </p>
                </motion.div>
              )}
              {working && (
                <motion.ol key="stages" className="sheet-stages" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                  {STAGES.map((s, i) => {
                    const st = i < stageIdx ? 'is-done' : i === stageIdx ? 'is-now' : '';
                    return (
                      <li key={s.k} className={st}>
                        <span className="sheet-stage-n" aria-hidden>
                          {i < stageIdx ? (
                            <motion.svg viewBox="0 0 12 12" width="12" height="12" initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 22 }}>
                              <path d="M2.5 6.2 5 8.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                            </motion.svg>
                          ) : i === stageIdx ? (
                            <span className="spin" />
                          ) : (
                            <span className="mono">{i + 1}</span>
                          )}
                        </span>
                        <span>
                          <strong>{s.t}</strong>
                          <span className="sheet-stage-d">{s.d}</span>
                        </span>
                      </li>
                    );
                  })}
                  {live?.stage && (
                    <li className="sheet-live">
                      <TxStage stage={live.stage} since={live.since} />
                    </li>
                  )}
                </motion.ol>
              )}
              {phase === 'done' && (
                <motion.div key="done" className="sheet-done" initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }} animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }} transition={{ duration: 0.5, ease: EASE_OUT }}>
                  <p className="sheet-done-big">Sealed.</p>
                  <p className="sheet-done-p">
                    Your half is on the chain and nobody can read it. If <span data-seal>@{target.handle}</span> ever seals theirs, you’ll both know at once.
                    If not, this is where it ends, silently.
                  </p>
                  <button className="btn solid" onClick={onClose}>
                    Back to the directory
                  </button>
                </motion.div>
              )}
              {phase === 'error' && (
                <motion.div key="err" className="sheet-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <p className="sheet-done-big">The contract said no.</p>
                  <p className="mono sheet-err">{err}</p>
                  <button className="btn" onClick={onClose}>
                    Close
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
