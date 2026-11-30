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
  const ref = useRef<HTMLDivElement>(null);
  // Decoding the counters needs the onchain runtime (WASM), so the read starts only as this card comes near.
  const { status, stats } = useLedgerStats(ref);
  const short = `${(room.contract.address as string).slice(0, 8)}…${(room.contract.address as string).slice(-4)}`;
  return (
    <div className="bento-card live-card" ref={ref}>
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

// v2 on Preview: prover key size, proving time and fee, from README.md's circuits table and EVIDENCE.md.
const CIRCUITS = [
  { c: 'admit', key: '24.6 MB', t: '4.6–5.0 s', fee: '0.21–0.49' },
  { c: 'signal', key: '24.7 MB', t: '5.3–6.1 s', fee: '0.24–0.53' },
  { c: 'respond', key: '4.2 MB', t: '1.4–1.6 s', fee: '0.23–0.26' },
  { c: 'confirm', key: '4.2 MB', t: '1.3–1.4 s', fee: '0.31–0.33' },
  { c: 'leaveNote', key: '2.1 MB', t: '0.8 s', fee: '0.26–0.65' },
  { c: 'setProfile', key: '2.1 MB', t: '—', fee: '—' },
  { c: 'stamp', key: '2.1 MB', t: '0.8 s', fee: '0.26' },
];
/** Test count, kept in step with README.md and the docs. */
const TESTS = '299';

// The v2 room's human match, then the first stamp: EVIDENCE.md, "A human match on v2" and "Stamps".
const TXS = [
  { what: 'A new member joins from a browser', h: '28708c7b3a2b93c4747051d0d70ab742e834fad6e8689a9e1058088f05ada670', b: 290758, fee: '0.49' },
  { what: 'They seal for @acme', h: '2ea51bd2a7349e5087eed327d61028079a630a451f6799dd22843bf246b8742a', b: 291528, fee: '0.29' },
  { what: '@acme seals back', h: 'cb8201175b195be56859b89a7ad657b9c2a30219bc0eccc77ac25389abdd98be', b: 292010, fee: '0.29' },
  { what: 'The match is recorded', h: '6ac88f02edeeaa5298c31c9962cd0897505352ae595bc4a2d4d783c4857c9098', b: 292040, fee: '0.33' },
  { what: 'A sealed note, with a file', h: 'f31cdb2bf823225f5d44ff08715539546006d17b4ff9c005d992f3e6bb4c6184', b: 292051, fee: '0.26' },
  { what: '@acme stamps its role brief', h: '000a5ff01aa9cc4d446d41924454f0e08ecacbd7d6105c9e1a7a906d0dbd00ba', b: 293509, fee: '0.26' },
];

export function Midnight() {
  return (
    <section className="section midnight" id="midnight">
      <div className="wrap">
        <div className="sec-head sec-head-row">
          <div>
            <span className="eyebrow">
              <span className="n">05</span> Built on Midnight
            </span>
            <h2 className="h2">
              Proven, <span className="dim">not promised.</span>
            </h2>
          </div>
          <p className="lead">
            Every move is a zero-knowledge proof checked by a Compact contract on Midnight. Secrets stay on your device as witnesses. Only tags, nullifiers,
            match ids, public profiles and sealed notes reach the ledger.
          </p>
        </div>

        <div className="bento">
          <LiveCard />

          <div className="bento-card">
            <TreeViz />
            <h3 className="bc-title">Anonymous membership</h3>
            <p className="bc-text">
              Members are leaves in a <code>HistoricMerkleTree&lt;10, JubjubPoint&gt;</code>. Each move proves a path to the root, so the chain learns “some member”,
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
                  <th>prover key</th>
                  <th>proving</th>
                  <th>DUST</th>
                </tr>
              </thead>
              <tbody>
                {CIRCUITS.map((c) => (
                  <tr key={c.c}>
                    <td>{c.c}</td>
                    <td>{c.key}</td>
                    <td>{c.t}</td>
                    <td>{c.fee}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <h3 className="bc-title">Seven circuits</h3>
            <p className="bc-text">
              Compact language 0.28 (toolchain 0.36.1), proof server 9.0.2, {TESTS} tests. <span className="mono">stamp</span> joined the live room in place, with one maintenance
              transaction.
            </p>
          </div>

          <div className="bento-card proof-card">
            <div className="bc-top">
              <h3 className="bc-title">Ran end to end on Preview</h3>
              <span className="chip">
                <span className="pulse-dot" /> v2 room · all SUCCESS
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
                  <span className="tx-p mono dim">{t.fee} DUST</span>
                </li>
              ))}
            </ul>
            <a className="bc-link ulink" href={`${REPO}/blob/main/EVIDENCE.md#v2-on-preview`} target="_blank" rel="noreferrer">
              Every hash, and one command to check them, in EVIDENCE.md ↗
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
