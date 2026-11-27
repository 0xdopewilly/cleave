import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// "What each seat can see": pick a seat and every row re-renders from that seat's point of view.
// Anything a seat can never learn is drawn as a redaction bar.

type SeatId = 'you' | 'them' | 'chain' | 'all';
const SEATS: { id: SeatId; label: string }[] = [
  { id: 'you', label: 'You' },
  { id: 'them', label: '@acme' },
  { id: 'chain', label: 'The chain' },
  { id: 'all', label: 'Everyone else' },
];

const NEVER = null;
const ROWS: { q: string; v: Record<SeatId, string | null>; key?: boolean }[] = [
  {
    q: 'You sealed a half for @acme',
    v: { you: 'Yes, and only you know it', them: 'Someone did. Not who.', chain: 'An envelope point and a tag', all: 'A member did something' },
  },
  {
    q: '@acme never seals back',
    v: { you: 'Stays with you, for good', them: NEVER, chain: NEVER, all: NEVER },
    key: true,
  },
  {
    q: 'You both seal',
    v: { you: 'It’s mutual: @acme', them: 'It’s mutual: you', chain: 'One match id', all: 'A match happened' },
  },
  {
    q: 'What you write after a match',
    v: { you: 'Every word', them: 'Every word', chain: 'Sealed notes, all one size', all: NEVER },
  },
  {
    q: 'Which member acted',
    v: { you: 'You', them: NEVER, chain: 'A valid membership proof', all: NEVER },
  },
  {
    q: 'Your membership',
    v: { you: 'Yes', them: 'Your handle is listed', chain: 'A directory entry and a tree leaf', all: 'Your handle is listed' },
  },
];

export function Seats() {
  const [seat, setSeat] = useState<SeatId>('them');
  return (
    <section className="section seats" id="seats">
      <div className="wrap">
        <div className="sec-head">
          <span className="eyebrow">
            <span className="n">03</span> Privacy
          </span>
          <h2 className="h2">
            Same room. <span className="dim">Four very different views.</span>
          </h2>
          <p className="lead">The person you seal for learns how many people did, never who. Pick a seat and see exactly what it gets.</p>
        </div>

        <div className="seats-card">
          <div className="seg" role="tablist" aria-label="Seat">
            {SEATS.map((s) => (
              <button key={s.id} role="tab" aria-selected={seat === s.id} className={`seg-btn${seat === s.id ? ' is-on' : ''}`} onClick={() => setSeat(s.id)}>
                {seat === s.id && <motion.span layoutId="seg-pill" className="seg-pill" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                <span>{s.label}</span>
              </button>
            ))}
          </div>

          <ul className="seat-rows">
            {ROWS.map((r, i) => {
              const val = r.v[seat];
              return (
                <li key={r.q} className={`seat-row${r.key ? ' is-key' : ''}`}>
                  <span className="seat-q">{r.q}</span>
                  <span className="seat-v">
                    <AnimatePresence mode="popLayout" initial={false}>
                      <motion.span
                        key={seat}
                        className={val === NEVER ? 'never' : 'val'}
                        initial={{ y: '70%', opacity: 0 }}
                        animate={{ y: '0%', opacity: 1, transition: { duration: 0.5, ease: EASE_OUT, delay: i * 0.035 } }}
                        exit={{ y: '-70%', opacity: 0, transition: { duration: 0.22 } }}
                      >
                        {val === NEVER ? (
                          <>
                            <i aria-hidden />
                            <span className="mono">never</span>
                          </>
                        ) : (
                          val
                        )}
                      </motion.span>
                    </AnimatePresence>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="caveats">
          <span className="label">What it doesn’t hide</span>
          <ul>
            <li>Which circuit ran, and when.</li>
            <li>Directory handles. They’re public so members have someone to pick.</li>
            <li>How many envelopes are addressed to you, and only you can count them.</li>
            <li>When a pair writes: note and stamp times on chain, message times on the relays.</li>
          </ul>
        </div>
      </div>
    </section>
  );
}
