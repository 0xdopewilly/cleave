import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// § 04: the index of rooms. One protocol for every two-sided market where asking first costs something.

type Room = { n: string; room: string; a: string; b: string; why: string; kind: 'Careers' | 'Capital' | 'People' };

const ROOMS: Room[] = [
  { n: '01', room: 'Jobs', a: 'Candidate', b: 'Company', why: 'Open to work, but only for them. Your boss never finds out you looked.', kind: 'Careers' },
  { n: '02', room: 'Co-founders', a: 'Builder', b: 'Builder', why: 'Ask a friend to start a company without risking the friendship.', kind: 'People' },
  { n: '03', room: 'Acquisitions', a: 'Acquirer', b: 'Founder', why: '“Would you sell?” is a question neither side can afford to ask first.', kind: 'Capital' },
  { n: '04', room: 'Investors', a: 'Fund', b: 'Founder', why: 'Signal conviction without telling the market you are raising.', kind: 'Capital' },
  { n: '05', room: 'Poaching', a: 'Team lead', b: 'Engineer', why: 'Approach a rival’s engineer without tipping off the rival.', kind: 'Careers' },
  { n: '06', room: 'Reunions', a: 'Ex-colleague', b: 'Ex-colleague', why: '“We should work together again.” Only if they think so too.', kind: 'People' },
];

const FILTERS = ['All', 'Careers', 'Capital', 'People'] as const;

export function IndexTable() {
  const [f, setF] = useState<(typeof FILTERS)[number]>('All');
  const rows = ROOMS.filter((r) => f === 'All' || r.kind === f);
  return (
    <section className="section" id="index">
      <div className="wrap">
        <div className="section-head">
          <span className="label">§ 04 — The index</span>
          <h2>
            One protocol. <em>Every two-sided room.</em>
          </h2>
        </div>

        <div className="pills" role="tablist" aria-label="Filter rooms">
          {FILTERS.map((x) => (
            <button key={x} role="tab" aria-selected={f === x} className={`pill${f === x ? ' is-on' : ''}`} onClick={() => setF(x)}>
              {x}
            </button>
          ))}
        </div>

        <div className="index-table">
          <div className="index-head label">
            <span>№</span>
            <span>Room</span>
            <span>Half A</span>
            <span>Half B</span>
            <span>Why it needs Mutual</span>
          </div>
          <AnimatePresence initial={false} mode="popLayout">
            {rows.map((r) => (
              <motion.div
                key={r.n}
                layout
                className={`index-row${r.n === '01' ? ' is-flagship' : ''}`}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.45, ease: EASE_OUT }}
              >
                <span className="mono index-n">{r.n}</span>
                <span className="index-room">
                  {r.room}
                  {r.n === '01' && <span className="label index-flag">Flagship</span>}
                </span>
                <span className="mono index-half">{r.a}</span>
                <span className="mono index-half">{r.b}</span>
                <span className="index-why">{r.why}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}
