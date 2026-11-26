import { useState } from 'react';
import { motion } from 'motion/react';
import { Scramble } from '../lib/Scramble';

// § 03: the privacy table. The same events are shown from four seats. Every
// cell must be true to the contract: what each party can actually compute from
// the ledger and their own secrets.

const SEATS = ['You', 'Them', 'The chain', 'Everyone else'] as const;
type Seat = (typeof SEATS)[number];

type Cell = { t: string; tone?: 'mutual' | 'sealed' | 'muted' };
type Row = { q: string; cells: Record<Seat, Cell> };

const ROWS: Row[] = [
  {
    q: 'You sealed a half for @acme',
    cells: {
      You: { t: 'Yes — you picked @acme' },
      Them: { t: 'Someone sealed a half for us. Not who.', tone: 'muted' },
      'The chain': { t: 'envelope 0x9c41…e10b', tone: 'sealed' },
      'Everyone else': { t: 'A member made a move', tone: 'muted' },
    },
  },
  {
    q: 'Who sealed halves for you',
    cells: {
      You: { t: '3 sealed for you. Not who.' },
      Them: { t: 'Nothing', tone: 'muted' },
      'The chain': { t: 'unlinkable tags', tone: 'sealed' },
      'Everyone else': { t: 'Nothing', tone: 'muted' },
    },
  },
  {
    q: 'You and @acme both sealed',
    cells: {
      You: { t: 'It’s mutual — @acme', tone: 'mutual' },
      Them: { t: 'It’s mutual — @alice', tone: 'mutual' },
      'The chain': { t: 'match id 0x41d7…c47e', tone: 'sealed' },
      'Everyone else': { t: 'A match happened. Not between whom.', tone: 'muted' },
    },
  },
  {
    q: 'Interest that was never returned',
    cells: {
      You: { t: 'Only you know you asked' },
      Them: { t: 'Never revealed', tone: 'muted' },
      'The chain': { t: 'Never revealed', tone: 'sealed' },
      'Everyone else': { t: 'Never revealed', tone: 'muted' },
    },
  },
  {
    q: 'Which member made a move',
    cells: {
      You: { t: 'You did' },
      Them: { t: 'Unknown', tone: 'muted' },
      'The chain': { t: 'a membership proof', tone: 'sealed' },
      'Everyone else': { t: 'Unknown', tone: 'muted' },
    },
  },
  {
    q: 'Your membership',
    cells: {
      You: { t: 'Verified member @alice' },
      Them: { t: '@alice is in the directory' },
      'The chain': { t: 'directory entry + tree leaf', tone: 'sealed' },
      'Everyone else': { t: '@alice is in the directory' },
    },
  },
];

export function ChainSees() {
  const [seat, setSeat] = useState<Seat>('You');
  return (
    <section className="section" id="chain">
      <div className="wrap">
        <div className="section-head">
          <span className="label">§ 03 — Who sees what</span>
          <h2>
            What the chain sees. <em>What you see.</em>
          </h2>
        </div>

        <div className="seat-switch" role="tablist" aria-label="View as">
          <span className="label seat-switch-label">View as</span>
          {SEATS.map((s) => (
            <button key={s} role="tab" aria-selected={seat === s} className={`seat${seat === s ? ' is-on' : ''}`} onClick={() => setSeat(s)}>
              {seat === s && <motion.span layoutId="seat-pill" className="seat-pill" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
              <span className="seat-text">{s}</span>
            </button>
          ))}
        </div>

        <div className="ledger" role="table" aria-label={`Viewed as ${seat}`}>
          {ROWS.map((r, i) => {
            const c = r.cells[seat];
            return (
              <div key={r.q} className="ledger-row" role="row">
                <span className="mono ledger-n" role="cell">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="ledger-q" role="rowheader">
                  {r.q}
                </span>
                <Scramble
                  as="span"
                  role="cell"
                  text={c.t}
                  duration={520}
                  className={`ledger-a tone-${c.tone ?? 'plain'}`}
                  set={c.tone === 'sealed' ? '0123456789abcdef' : 'abcdefghijklmnopqrstuvwxyz'}
                />
              </div>
            );
          })}
        </div>
        <p className="label ledger-note">
          Directory handles are public by design. Members choose what goes in their handle.
        </p>
      </div>
    </section>
  );
}
