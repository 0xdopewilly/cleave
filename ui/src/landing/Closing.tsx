import { useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { SplitFlap } from '../components/SplitFlap';
import { InkText } from '../components/InkText';
import { useLedgerStats } from '../lib/stats';
import { EASE_OUT } from '../lib/motion';
import { navigate } from '../lib/router';
import room from '../../../deployments/preview-room.json';

export function Board() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '0px 0px -20% 0px' });
  const { status, stats } = useLedgerStats();
  const v = (n: number | undefined) => (n === undefined ? '------' : String(n));
  const rows = [
    { k: 'Verified members', v: v(stats?.members) },
    { k: 'Halves sealed', v: v(stats?.signals) },
    { k: 'Mutuals revealed', v: v(stats?.matches), accent: true },
    { k: 'One-sided signals revealed', v: '0', fixed: true },
  ];
  return (
    <section className="section night board-section" id="board">
      <div className="wrap" ref={ref}>
        <div className="section-head">
          <span className="label">§ 05 — The board</span>
          <h2>
            Departures, <em>arrivals.</em> Never names.
          </h2>
        </div>
        <div className="board">
          <div className="board-top label">
            <span>Cleave · open room · Midnight Preview</span>
            <span className={`board-status is-${status}`}>
              <i aria-hidden /> {status === 'live' ? 'Live from the ledger' : status === 'pending' ? 'Connecting' : 'Awaiting Preview deployment'}
              {stats?.block ? ` · block ${stats.block.toLocaleString()}` : ''}
            </span>
          </div>
          {rows.map((r) => (
            <div key={r.k} className="board-row">
              <span className="board-k mono">{r.k}</span>
              <SplitFlap value={r.v} start={inView} accent={r.accent} />
              {r.fixed && <span className="label board-fixed">by construction</span>}
            </div>
          ))}
          <p className="label board-note">
            Counts are aggregates refreshed every 20 s. The board never shows single events, so it can’t be used to time anyone’s
            move.
          </p>
        </div>
      </div>
    </section>
  );
}

const MANIFESTO =
  'The first move should be free. Interest is information, and information leaks. We think the only fair way to find out whether someone wants what you want is to ask in a way that cannot be heard unless they are already asking back. That is all Cleave is: a sealed half, a silence that costs nothing, and a fit that only two people can see.';

export function Manifesto() {
  return (
    <section className="section night manifesto-section">
      <div className="wrap">
        <span className="label">§ 06 — Manifesto</span>
        <InkText text={MANIFESTO} className="manifesto" offset={['start 0.9', 'end 0.55']} />
        <div className="manifesto-cta">
          <a
            className="btn manifesto-btn"
            href="/app"
            onClick={(e) => {
              e.preventDefault();
              navigate('/app');
            }}
          >
            <span className="roll">
              <span>Seal your first half</span>
              <span aria-hidden>Seal your first half</span>
            </span>
            <span className="arrow">→</span>
          </a>
        </div>
      </div>
    </section>
  );
}

const NOTES = [
  {
    q: 'Is anything about me public?',
    a: 'Your handle in the directory, because members need someone to pick. Beyond that, the chain records that some member made a move at some block. Never who, never for whom.',
  },
  {
    q: 'Can the person I signal find out?',
    a: 'They learn that someone sealed a half for them, nothing more. Only if they seal one back do the halves fit, and then you both know at the same moment.',
  },
  {
    q: 'What stops spam and fishing?',
    a: 'Each member has eight sealed halves, and each one needs a zero-knowledge proof of membership. You can seal only one half per person, and a nullifier enforces it without revealing who you are.',
  },
  {
    q: 'Who decides who is a member?',
    a: 'Each room has an operator who admits verified members: a recruiter network, a founder community, an alumni group. The operator sees the directory and nothing else.',
  },
  {
    q: 'Why Midnight?',
    a: 'Because a Midnight contract can check a secret without seeing it. Every rule in Cleave is enforced in zero knowledge: membership, one half per person, and a match only if both sides sealed.',
  },
  {
    q: 'What does the chain leave visible?',
    a: 'Which kind of action happened (seal, answer, confirm) and when. Not who acted, not who they picked. We say this plainly because privacy tools that overclaim do harm.',
  },
];

export function Footnotes() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <section className="section" id="notes">
      <div className="wrap notes-grid">
        <div>
          <span className="label">Footnotes</span>
          <h2 className="prose-title">
            Questions, <em>answered plainly.</em>
          </h2>
        </div>
        <div className="notes">
          {NOTES.map((n, i) => (
            <div key={n.q} className={`note${open === i ? ' is-open' : ''}`}>
              <button className="note-q" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <span className="mono note-n">{String(i + 1).padStart(2, '0')}</span>
                <span>{n.q}</span>
                <span className="note-icon" aria-hidden />
              </button>
              <AnimatePresence initial={false}>
                {open === i && (
                  <motion.div
                    className="note-a-wrap"
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.5, ease: EASE_OUT }}
                  >
                    <p className="note-a">{n.a}</p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function Colophon({ contract = room.contract.address as string }: { contract?: string }) {
  return (
    <footer className="colophon">
      <div className="wrap colophon-grid">
        <div className="colophon-mark">
          <span className="wordmark colophon-word">CLEAVE</span>
        </div>
        <div className="colophon-cols">
          <div>
            <span className="label">Colophon</span>
            <p>Set in Newsreader, Martian Mono, Mona Sans and Redaction. Printed on Midnight Preview.</p>
          </div>
          <div>
            <span className="label">Contract</span>
            <p className="mono colophon-addr">{contract}</p>
            <p className="label">Open room · Midnight Preview · block {Number(room.contract.blockHeight).toLocaleString()}</p>
          </div>
          <div>
            <span className="label">Source</span>
            <p>
              <a href="https://github.com/0xdopewilly/cleave">github.com/0xdopewilly/cleave</a> · Apache-2.0
            </p>
          </div>
          <div>
            <span className="label">Built on</span>
            <p>Midnight · Compact · zero-knowledge proofs</p>
          </div>
        </div>
      </div>
    </footer>
  );
}
