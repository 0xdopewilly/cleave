import { useEffect, useRef } from 'react';
import { animate, motion, useInView, useMotionValue, useTransform } from 'motion/react';
import { useLedgerStats } from '../lib/stats';
import room from '../../../deployments/preview-room.json';

// Built on Midnight: live counters from the open room, the primitives that make it private,
// and the real-proof run on Preview.

const REPO = 'https://github.com/0xdopewilly/cleave';

function Num({ value }: { value: number | undefined }) {
  const mv = useMotionValue(0);
  const text = useTransform(mv, (v) => Math.round(v).toLocaleString());
  useEffect(() => {
    if (value === undefined) return;
    const c = animate(mv, value, { duration: 1.4, ease: [0.16, 1, 0.3, 1] });
    return () => c.stop();
  }, [value, mv]);
  return <motion.span>{value === undefined ? '—' : text}</motion.span>;
}

function LiveCard() {
  const { status, stats } = useLedgerStats();
  const short = `${(room.contract.address as string).slice(0, 8)}…${(room.contract.address as string).slice(-4)}`;
  return (
    <div className="bento-card live-card">
      <div className="bc-top">
        <span className="chip">
          <span className={`pulse-dot${status === 'live' ? '' : ' is-idle'}`} />
          {status === 'live' ? 'Read from the ledger' : status === 'pending' ? 'Connecting to Preview' : 'Preview unreachable'}
        </span>
        <span className="mono dim">{stats?.block ? `block ${stats.block.toLocaleString()}` : ''}</span>
      </div>
      <div className="live-stats">
        <div>
          <span className="ls-n">
            <Num value={stats?.members} />
          </span>
          <span className="ls-k">Verified members</span>
        </div>
        <div>
          <span className="ls-n">
            <Num value={stats?.signals} />
          </span>
          <span className="ls-k">Halves sealed</span>
        </div>
        <div>
          <span className="ls-n is-mutual">
            <Num value={stats?.matches} />
          </span>
          <span className="ls-k">Mutuals</span>
        </div>
        <div>
          <span className="ls-n">0</span>
          <span className="ls-k">One-sided ever revealed</span>
        </div>
      </div>
      <p className="bc-foot mono dim">
        Open room {short} · counts refresh every 20 s, never per event
      </p>
    </div>
  );
}

/** A Merkle path climbing from a member's leaf to the root, then the leaf goes dark: the proof says "a member", never which. */
function TreeViz() {
  const ref = useRef<SVGSVGElement>(null);
  const inView = useInView(ref, { margin: '-10% 0px' });
  const W = 280;
  const levels = [1, 2, 4, 8, 16];
  const y = (l: number) => 18 + l * 34;
  const x = (l: number, i: number) => ((i + 0.5) * W) / levels[l];
  const leaf = 10;
  const path: [number, number][] = [];
  for (let l = 4, i = leaf; l >= 0; l--, i = Math.floor(i / 2)) path.push([x(l, i), y(l)]);
  const d = 'M' + path.map((p) => p.join(' ')).join(' L');
  return (
    <svg ref={ref} viewBox={`0 0 ${W} 170`} className="tree" aria-hidden>
      {levels.slice(0, 4).map((n, l) =>
        Array.from({ length: n }, (_, i) => (
          <g key={`${l}-${i}`}>
            <line x1={x(l, i)} y1={y(l)} x2={x(l + 1, 2 * i)} y2={y(l + 1)} />
            <line x1={x(l, i)} y1={y(l)} x2={x(l + 1, 2 * i + 1)} y2={y(l + 1)} />
          </g>
        )),
      )}
      {levels.map((n, l) => Array.from({ length: n }, (_, i) => <circle key={`n${l}-${i}`} cx={x(l, i)} cy={y(l)} r={l === 4 ? 4 : 3} className="node" />))}
      <motion.path
        d={d}
        className="tree-path"
        initial={{ pathLength: 0 }}
        animate={inView ? { pathLength: [0, 1, 1, 1], opacity: [1, 1, 1, 0] } : { pathLength: 0 }}
        transition={{ duration: 3.4, times: [0, 0.45, 0.85, 1], ease: 'easeInOut', repeat: inView ? Infinity : 0, repeatDelay: 0.8 }}
      />
      <motion.circle
        cx={x(4, leaf)}
        cy={y(4)}
        r={5}
        className="tree-leaf"
        animate={inView ? { opacity: [1, 1, 0, 0] } : { opacity: 1 }}
        transition={{ duration: 3.4, times: [0, 0.4, 0.6, 1], repeat: inView ? Infinity : 0, repeatDelay: 0.8 }}
      />
      <motion.circle
        cx={x(0, 0)}
        cy={y(0)}
        r={5}
        className="tree-root"
        animate={inView ? { scale: [1, 1, 1.5, 1] } : { scale: 1 }}
        transition={{ duration: 3.4, times: [0, 0.45, 0.55, 0.7], repeat: inView ? Infinity : 0, repeatDelay: 0.8 }}
      />
    </svg>
  );
}

function Slots() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: '-15% 0px' });
  return (
    <div className={`slot-viz${inView ? ' is-on' : ''}`} ref={ref}>
      {Array.from({ length: 8 }, (_, i) => (
        <span key={i} className="sv" style={{ transitionDelay: `${0.35 + i * 0.22}s` }} />
      ))}
    </div>
  );
}

const CIRCUITS = [
  { c: 'admit', k: 13, key: '12.3 MB', t: '2.7–3.2 s' },
  { c: 'signal', k: 14, key: '24.7 MB', t: '5.6–6.5 s' },
  { c: 'respond', k: 13, key: '12.3 MB', t: '—' },
  { c: 'confirm', k: 13, key: '12.3 MB', t: '3.2 s' },
];

const TXS = [
  { what: 'alice seals for acme', h: '3abc4ab81f6ca8a23b43ac392bae2b293ba3dbede96a0db6d95219d7ee9b8c9c', b: 277509, p: '6.5 s' },
  { what: 'acme seals back, answering alice', h: '9355d771c619bfaa4c222539e283130a202180d583636c43dcf53d597287b779', b: 277513, p: '5.6 s' },
  { what: 'alice’s client confirms the match', h: '8da10d944ca5931cadcdc8f7e3fc9d0e5e96c32e59fe529fdf5dbac8af5395ce', b: 277517, p: '3.2 s' },
];

export function Midnight() {
  return (
    <section className="section midnight" id="midnight">
      <div className="wrap">
        <div className="sec-head sec-head-row">
          <div>
            <span className="eyebrow">
              <span className="n">04</span> Built on Midnight
            </span>
            <h2 className="h2">
              Proven, <span className="dim">not promised.</span>
            </h2>
          </div>
          <p className="lead">
            Every move is a zero-knowledge proof checked by a Compact contract on Midnight. Secrets stay on your device as witnesses. Only tags, nullifiers and
            match ids reach the ledger.
          </p>
        </div>

        <div className="bento">
          <LiveCard />

          <div className="bento-card">
            <TreeViz />
            <h3 className="bc-title">Anonymous membership</h3>
            <p className="bc-text">
              Members are leaves in a <code>MerkleTree&lt;10, JubjubPoint&gt;</code>. Each move proves a path to the root, so the chain learns “some member”,
              never which.
            </p>
          </div>

          <div className="bento-card">
            <div className="formula mono">
              <div>
                <span className="dim">E</span> = e·G
              </div>
              <div>
                <span className="dim">tag</span> = H(1, e·pk<sub>B</sub>)
              </div>
              <div className="dim">only B can find it: H(1, sk<sub>B</sub>·E)</div>
            </div>
            <h3 className="bc-title">Stealth envelopes</h3>
            <p className="bc-text">A one-time key per seal, computed on the Jubjub curve inside the circuit. Two seals by the same member can’t be linked.</p>
          </div>

          <div className="bento-card">
            <Slots />
            <h3 className="bc-title">Eight slots each</h3>
            <p className="bc-text">Slot and pair nullifiers cap fishing at eight seals per member and stop double-sealing. The target can’t compute either.</p>
          </div>

          <div className="bento-card circuits-card">
            <table className="circuits mono">
              <thead>
                <tr>
                  <th>circuit</th>
                  <th>k</th>
                  <th>prover key</th>
                  <th>proving</th>
                </tr>
              </thead>
              <tbody>
                {CIRCUITS.map((c) => (
                  <tr key={c.c}>
                    <td>{c.c}</td>
                    <td>{c.k}</td>
                    <td>{c.key}</td>
                    <td>{c.t}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="bc-title">Four circuits</h3>
            <p className="bc-text">Compact 0.28, ledger 9, proof server 9.0.2. Ten simulator tests cover leaks, replays, crossing signals and the slot limit.</p>
          </div>

          <div className="bento-card proof-card">
            <div className="bc-top">
              <h3 className="bc-title">Ran end to end on Preview</h3>
              <span className="chip">
                <span className="pulse-dot" /> 11 of 11 checks passed
              </span>
            </div>
            <ul className="txs">
              {TXS.map((t) => (
                <li key={t.h}>
                  <span className="tx-what">{t.what}</span>
                  <span className="tx-h mono">
                    {t.h.slice(0, 10)}…{t.h.slice(-6)}
                  </span>
                  <span className="tx-b mono dim">#{t.b.toLocaleString()}</span>
                  <span className="tx-p mono dim">{t.p} proving</span>
                </li>
              ))}
            </ul>
            <a className="bc-link ulink" href={`${REPO}/blob/main/deployments/preview.json`} target="_blank" rel="noreferrer">
              Full record in deployments/preview.json ↗
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
