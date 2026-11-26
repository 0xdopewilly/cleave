import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HoldToStamp } from './HoldToStamp';
import { HEX, Scramble, noise } from '../lib/Scramble';
import { EASE_OUT } from '../lib/motion';
import type { DirectoryRow, SealStage } from './engine/types';

type Phase = 'ready' | SealStage | 'done' | 'error';

const STAGES: { k: SealStage; t: string; d: string }[] = [
  { k: 'prove', t: 'Proving membership', d: 'You are in the tree. Which leaf stays private.' },
  { k: 'submit', t: 'Sealing the envelope', d: 'A one-time key only they can open.' },
  { k: 'filed', t: 'Filed', d: 'Two nullifiers spent. Your name is not in them.' },
  { k: 'sync', t: 'Checking for a fit', d: 'Clients sync. A match lands only if they sealed for you.' },
];

export function SealSheet({
  target,
  slotsLeft,
  onClose,
  onSeal,
}: {
  target: DirectoryRow | null;
  slotsLeft: number;
  onClose: () => void;
  onSeal: (t: string, stage: (s: SealStage) => void) => Promise<{ mutualWith?: string }>;
}) {
  const [phase, setPhase] = useState<Phase>('ready');
  const [err, setErr] = useState('');
  const envelope = useMemo(() => '0x' + noise(24, HEX), [target?.handle]);

  useEffect(() => {
    if (target) {
      setPhase('ready');
      setErr('');
    }
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (phase === 'ready' || phase === 'done' || phase === 'error') && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [target, phase, onClose]);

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

  const stageIdx = STAGES.findIndex((s) => s.k === phase);
  const working = stageIdx >= 0;

  return (
    <AnimatePresence>
      {target && (
        <motion.div className="sheet-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.35 }} onClick={() => !working && onClose()}>
          <motion.div
            className="sheet"
            role="dialog"
            aria-modal="true"
            aria-label={`Seal a half for @${target.handle}`}
            initial={{ y: '100%' }}
            animate={{ y: '0%' }}
            exit={{ y: '100%' }}
            transition={{ duration: 0.6, ease: EASE_OUT }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sheet-perf" aria-hidden />
            <div className="sheet-head">
              <span className="label">Ticket · one half</span>
              <button className="label sheet-x" onClick={onClose} disabled={working}>
                Close ✕
              </button>
            </div>

            <h3 className="sheet-title">
              You are sealing <em>one half</em> for <span data-seal>@{target.handle}</span>.
            </h3>
            <p className="sheet-sub">
              {target.role} · {target.org}
            </p>

            <div className="sheet-split">
              <div>
                <span className="label">Goes on chain</span>
                <ul className="sheet-list mono">
                  <li>
                    envelope <Scramble text={envelope} set={HEX} duration={1200} className="sheet-hash" />
                  </li>
                  <li>2 nullifiers (slot + pair)</li>
                  <li>4 responses (padded)</li>
                  <li>a membership proof</li>
                </ul>
              </div>
              <div>
                <span className="label">Stays on this device</span>
                <ul className="sheet-list mono">
                  <li>
                    who: <span data-seal>@{target.handle}</span>
                  </li>
                  <li>you: your member key</li>
                  <li>one-time key e</li>
                  <li>which slot you used</li>
                </ul>
              </div>
            </div>

            <AnimatePresence mode="wait">
              {phase === 'ready' && (
                <motion.div key="ready" className="sheet-action" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35 }}>
                  <HoldToStamp label="Hold to seal" onStamp={stamp} disabled={slotsLeft === 0} />
                  <p className="sheet-note">
                    {slotsLeft === 0
                      ? 'All eight of your halves are sealed.'
                      : `It can’t be taken back. ${slotsLeft} of 8 halves left. If they never seal theirs, nothing ever happens.`}
                  </p>
                </motion.div>
              )}
              {working && (
                <motion.ol key="stages" className="sheet-stages" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  {STAGES.map((s, i) => (
                    <li key={s.k} className={i < stageIdx ? 'is-done' : i === stageIdx ? 'is-now' : ''}>
                      <span className="mono sheet-stage-n">{i < stageIdx ? '✓' : String(i + 1).padStart(2, '0')}</span>
                      <span>
                        <strong>{s.t}</strong>
                        <span className="sheet-stage-d">{s.d}</span>
                      </span>
                    </li>
                  ))}
                </motion.ol>
              )}
              {phase === 'done' && (
                <motion.div key="done" className="sheet-done" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: EASE_OUT }}>
                  <p className="sheet-done-big">Sealed.</p>
                  <p>
                    Your half is on the chain and nobody can read it. If <span data-seal>@{target.handle}</span> ever seals theirs, you’ll both
                    know at once. If not, this is where it ends. Silently.
                  </p>
                  <button className="btn" onClick={onClose}>
                    Back to the directory
                  </button>
                </motion.div>
              )}
              {phase === 'error' && (
                <motion.div key="err" className="sheet-done" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                  <p className="sheet-done-big">The contract said no.</p>
                  <p className="mono">{err}</p>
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
