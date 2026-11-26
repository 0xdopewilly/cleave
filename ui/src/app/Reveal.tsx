import { useEffect, useMemo } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { seamGeometry } from '../lib/seam';
import { Scramble } from '../lib/Scramble';
import { haptic } from '../lib/motion';

// The reveal. Two halves fly in from opposite edges, the teeth lock, the seam
// floods vermilion, the stamp lands. Seen only by the two people in the pair.

const BOX = { x0: 20, y0: 20, x1: 780, y1: 440 };

export function Reveal({ me, them, block, onClose }: { me: string; them: string | null; block: number; onClose: () => void }) {
  const geo = useMemo(() => seamGeometry((them ?? 'x') + me + '41d7c0e2b95a3f86d1c47e20', BOX, 9, [10, 28]), [me, them]);

  useEffect(() => {
    if (!them) return;
    const t = window.setTimeout(() => haptic(30), 900);
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('keydown', onKey);
    };
  }, [them, onClose]);

  return (
    <AnimatePresence>
      {them && (
        <motion.div
          className="reveal"
          role="dialog"
          aria-modal="true"
          aria-label={`It's mutual with @${them}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.4 } }}
          transition={{ duration: 0.3 }}
        >
          <motion.div className="reveal-flash" initial={{ opacity: 0 }} animate={{ opacity: [0, 0, 0.9, 0] }} transition={{ duration: 1.3, times: [0, 0.6, 0.66, 1] }} />
          <div className="reveal-inner">
            <span className="label reveal-meta">Block {block.toLocaleString()} · match recorded</span>
            <svg viewBox="0 0 800 470" className="reveal-card" aria-hidden>
              <motion.g initial={{ x: -520, rotate: -6 }} animate={{ x: 0, rotate: 0 }} transition={{ duration: 0.85, ease: [0.7, 0, 0.2, 1] }} style={{ transformBox: 'view-box', transformOrigin: '200px 230px' }}>
                <path d={geo.left} className="reveal-paper" />
                <path d={geo.left} className="reveal-edge" />
                <text x="44" y="70" className="reveal-who">
                  @{me}
                </text>
                <text x="44" y="96" className="reveal-small">
                  HALF 1 OF 2
                </text>
              </motion.g>
              <motion.g initial={{ x: 520, rotate: 6 }} animate={{ x: 0, rotate: 0 }} transition={{ duration: 0.85, ease: [0.7, 0, 0.2, 1] }} style={{ transformBox: 'view-box', transformOrigin: '600px 230px' }}>
                <path d={geo.right} className="reveal-paper reveal-paper-r" />
                <path d={geo.right} className="reveal-edge" />
                <text x="756" y="70" className="reveal-who" textAnchor="end">
                  @{them}
                </text>
                <text x="756" y="96" className="reveal-small" textAnchor="end">
                  HALF 2 OF 2
                </text>
              </motion.g>
              <motion.path d={geo.seam} className="reveal-seam" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ delay: 0.85, duration: 0.55, ease: [0.16, 1, 0.3, 1] }} />
              <motion.text
                x="400"
                y="300"
                className="reveal-word"
                initial={{ opacity: 0, scale: 1.25 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ delay: 0.95, duration: 0.5, ease: [0.2, 0.9, 0.1, 1.15] }}
                style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              >
                MUTUAL
              </motion.text>
            </svg>
            <motion.div className="reveal-stamp" initial={{ opacity: 0, scale: 2.2, rotate: -26 }} animate={{ opacity: 1, scale: 1, rotate: -12 }} transition={{ delay: 1.25, duration: 0.42, ease: [0.2, 0.9, 0.1, 1.15] }}>
              <span>MUTUAL</span>
              <span className="mono">B·{block}</span>
            </motion.div>
            <h2 className="reveal-title">
              <Scramble text="It’s mutual." delay={1100} duration={700} set="abcdefghijklmnopqrstuvwxyz" />
            </h2>
            <p className="reveal-sub">
              You and <strong data-seal>@{them}</strong> both sealed a half. Only the two of you can see this. To everyone else it is one more
              match id on the ledger.
            </p>
            <motion.button className="btn reveal-btn" onClick={onClose} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.7, duration: 0.5 }}>
              Back to the room
            </motion.button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
