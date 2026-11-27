import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { EngineView } from './engine/types';
import { EASE_OUT } from '../lib/motion';
import { HalfGlyph } from './bits';
import { ROOM_NAME, ROOM_NUMBER } from '../../../src/room-public';

// "Your first match", as one line: where you are of four steps, and the one thing to do next.
// It ticks itself off from the room's real state.

export function NextStep({ view, isLive, onDismiss, onOpenPair }: { view: EngineView; isLive: boolean; onDismiss: () => void; onOpenPair: (h: string) => void }) {
  const [copied, setCopied] = useState(false);
  const noticed = view.sealedForMe > 0;
  const sealed = view.directory.some((d) => d.youSealed) || view.matches.length > 0;
  const matched = view.matches.length > 0;
  const done = [true, noticed, sealed, matched];
  const doneCount = done.filter(Boolean).length;
  // The next thing to do: sealing is up to you, so it comes before waiting to be noticed.
  const step = matched ? 3 : !sealed ? 2 : !noticed ? 1 : 3;

  const share = async () => {
    const text = `I'm @${view.me} in Room ${ROOM_NUMBER} · ${ROOM_NAME} on Cleave. Seal a half for me if you'd want to talk. Neither of us finds out unless it's mutual: ${window.location.origin}/app${isLive ? '?mode=live' : ''}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      /* dismissed */
    }
  };

  const copy: Record<number, { t: string; d: string; cta?: React.ReactNode }> = {
    1: {
      t: noticed ? `${view.sealedForMe} sealed for you` : 'Get noticed',
      d: isLive
        ? 'Share your handle. When someone seals for you, your count goes up. Never their name.'
        : 'Give the room a moment. When someone seals for you, your count goes up. Never their name.',
      cta: isLive ? (
        <button className="btn sm" onClick={share}>
          {copied ? 'Copied' : 'Share my handle'}
        </button>
      ) : undefined,
    },
    2: { t: 'Seal for someone you’d want', d: 'Open a profile below, or press Seal and hold. They see a count, never you.' },
    3: matched
      ? {
          t: `It’s mutual with @${view.matches[0]}`,
          d: 'You both sealed, so only the two of you can see it. Your notes are waiting.',
          cta: (
            <button className="btn sm accent" onClick={() => onOpenPair(view.matches[0]!)}>
              Open your notes
            </button>
          ),
        }
      : { t: 'Wait for a fit', d: 'If they seal for you too, you both see it at once. If not, nobody ever knows you asked.' },
  };
  const c = copy[step]!;

  return (
    <section className={`next card${matched ? ' is-mutual' : ''}`} aria-label="Your first match">
      <div className="next-prog" aria-label={`${doneCount} of 4 done`}>
        {done.map((d, i) => (
          <i key={i} className={d ? 'is-done' : i === step ? 'is-now' : ''} />
        ))}
      </div>
      <div className="next-body">
        <span className="label">
          Your first match <span className="dim">· {doneCount} of 4</span>
        </span>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={c.t} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.3, ease: EASE_OUT }}>
            <p className="next-t">
              {matched && <HalfGlyph state="mutual" />} {c.t}
            </p>
            <p className="next-d">{c.d}</p>
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="next-side">
        {c.cta}
        <button className="next-x" onClick={onDismiss} aria-label="Hide the guide">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
            <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </section>
  );
}
