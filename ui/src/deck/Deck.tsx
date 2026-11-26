import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { seamGeometry } from '../lib/seam';
import { EASE_OUT } from '../lib/motion';
import { navigate } from '../lib/router';
import deployment from '../../../deployments/preview.json';
import './deck.css';

// The pitch deck, in the same paper and ink as the site. Arrow keys, swipe or
// click to move between slides. `?print` lays every slide out as a 16:9 page
// for the PDF export.

const E2E = deployment.e2e?.steps ?? [];
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-6)}`;

function Seam({ seed, step }: { seed: string; step: 'apart' | 'mutual' }) {
  const g = useMemo(() => seamGeometry(seed, { x0: 10, y0: 10, x1: 590, y1: 330 }, 9, [8, 22]), [seed]);
  return (
    <svg viewBox="0 0 600 340" className="dk-seam" aria-hidden>
      <path d={g.left} className="dk-paper" />
      <path d={g.left} className="dk-edge" />
      <g transform={step === 'apart' ? 'translate(90 0) rotate(3 450 170)' : undefined}>
        <path d={g.right} className="dk-paper dk-paper-r" />
        <path d={g.right} className="dk-edge" />
      </g>
      {step === 'mutual' && <path d={g.seam} className="dk-seam-ink" />}
    </svg>
  );
}

function Slide({ n, kicker, children, night = false }: { n: number; kicker: string; children: ReactNode; night?: boolean }) {
  return (
    <section className={`dk-slide${night ? ' night' : ''}`}>
      <header className="dk-top label">
        <span>CLEAVE · {kicker}</span>
        <span>{String(n).padStart(2, '0')} / 12</span>
      </header>
      <div className="dk-body">{children}</div>
    </section>
  );
}

const SLIDES: ((n: number) => ReactNode)[] = [
  (n) => (
    <Slide n={n} kicker="Midnight Buildathon · Wave 3">
      <div className="dk-cover">
        <h1 className="dk-hero">
          Shoot your shot.
          <br />
          <em>If it isn’t mutual,</em>
          <br />
          <em>nobody ever knows.</em>
        </h1>
        <div className="dk-cover-side">
          <Seam seed="9f3a51c2e07b48d6a1f0c39e5b2d7a84c61e0f93" step="mutual" />
          <p className="label">Double-blind interest matching on Midnight</p>
        </div>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 01 The problem">
      <h2 className="dk-h">
        Asking first <em>costs you.</em>
      </h2>
      <div className="dk-cols3">
        <div>
          <span className="label">Jobs</span>
          <p>Tell a rival company you’re open, and you’ve told your boss’s competitor.</p>
        </div>
        <div>
          <span className="label">Deals</span>
          <p>“Would you sell?” tells the market you’re buying. “Would you buy?” tells it you’re selling.</p>
        </div>
        <div>
          <span className="label">Co-founders</span>
          <p>Ask a friend to start a company and a no costs you the friendship.</p>
        </div>
      </div>
      <p className="dk-kicker">So nobody asks, and good matches die in silence.</p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 02 The insight">
      <h2 className="dk-h">
        Interest is information.
        <br />
        <em>One-sided interest must be unprovable.</em>
      </h2>
      <p className="dk-lead">
        The only fair way to ask is in a way that can’t be heard unless the other person is already asking back. Cleave makes
        unreturned interest invisible to everyone: the target, the operator, the chain and us.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 03 Why the obvious design fails">
      <h2 className="dk-h">
        Shared-secret tags <em>leak to the target.</em>
      </h2>
      <div className="dk-cols2">
        <div className="dk-card">
          <span className="label">Textbook</span>
          <p className="mono dk-code">tag = H(skA·pkB) = H(skB·pkA)</p>
          <p>Both post the tag, and two equal tags mean a match. But B can compute H(skB·pkX) for every member X and check the ledger, so B learns who likes them without committing.</p>
        </div>
        <div className="dk-card is-good">
          <span className="label">Cleave</span>
          <p className="mono dk-code">E = e·G · tag = H(1, e·pkB)</p>
          <p>A stealth envelope only B can find. B learns a count, never a name. The match needs A’s proof that it authored E and that B answered it.</p>
        </div>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 04 The protocol">
      <h2 className="dk-h">
        Three moves. <em>Nothing in between.</em>
      </h2>
      <ol className="dk-steps">
        <li>
          <span className="mono">01</span>
          <strong>Seal</strong>
          <p>Prove membership anonymously (Merkle path in zero knowledge). Spend slot and pair nullifiers. Post a stealth envelope.</p>
        </li>
        <li>
          <span className="mono">02</span>
          <strong>Silence</strong>
          <p>The target scans the inbox with their key and sees “2 sealed for you”. Not who. If they never seal back, it ends there.</p>
        </li>
        <li>
          <span className="mono">03</span>
          <strong>Match</strong>
          <p>The second sealer answers H(2, sk·X, s) for each envelope X addressed to them. The first sealer’s client confirms, and H(5, s) is recorded.</p>
        </li>
      </ol>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 05 Who sees what">
      <h2 className="dk-h">
        What the chain sees. <em>What you see.</em>
      </h2>
      <table className="dk-table">
        <thead>
          <tr>
            <th />
            <th>You</th>
            <th>Them</th>
            <th>Chain</th>
            <th>Everyone</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>You sealed for @acme</td>
            <td>yes</td>
            <td>a count</td>
            <td className="mono">envelope</td>
            <td>a move</td>
          </tr>
          <tr>
            <td>Who sealed for you</td>
            <td>a count</td>
            <td>—</td>
            <td className="mono">tags</td>
            <td>—</td>
          </tr>
          <tr>
            <td>Both sealed</td>
            <td className="is-m">✓ @acme</td>
            <td className="is-m">✓ you</td>
            <td className="mono">match id</td>
            <td>a match</td>
          </tr>
          <tr>
            <td>Never returned</td>
            <td>only you</td>
            <td>never</td>
            <td>never</td>
            <td>never</td>
          </tr>
        </tbody>
      </table>
      <p className="label dk-note">Public by design: directory handles, which circuit ran, and when.</p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 06 Built on Midnight">
      <h2 className="dk-h">
        Every rule, <em>in zero knowledge.</em>
      </h2>
      <div className="dk-grid">
        {[
          ['Jubjub in-circuit', 'ecMulGenerator / ecMul: authorship and answers are proven, not trusted'],
          ['MerkleTree<10>', 'anonymous membership for sender and target'],
          ['Set nullifiers', '8 slots per member, one seal per pair'],
          ['Map inbox · Set responses', 'stealth envelopes, pair-keyed answers'],
          ['Witnesses + disclose', 'keys, targets and one-time keys never leave the device'],
          ['Preview · Lace · indexer', 'real proofs on chain, ledger decoded in the browser'],
        ].map(([a, b]) => (
          <div key={a} className="dk-cell">
            <strong className="mono">{a}</strong>
            <p>{b}</p>
          </div>
        ))}
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 07 Proof on Preview" night>
      <h2 className="dk-h">
        A real match. <em>11 of 11 checks.</em>
      </h2>
      <table className="dk-table dk-proof">
        <tbody>
          {E2E.map((s) => (
            <tr key={s.txHash}>
              <td>{s.note}</td>
              <td className="mono">{short(s.txHash)}</td>
              <td className="mono">#{s.blockHeight.toLocaleString()}</td>
              <td className="mono">{(s.provingMs / 1000).toFixed(1)} s proof</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dk-lead dk-small">
        One-sided gave no match. The target’s count went 0 → 1 and a bystander saw nothing. No new ledger value contains a member key.
        A forged confirm was rejected: <span className="mono">“No such signal”</span>. Contract{' '}
        <span className="mono">{short(deployment.contract.address)}</span>.
      </p>
      <div className="dk-k mono">
        <span>signal k14 · 24.7 MB</span>
        <span>admit / respond / confirm k13 · 12.3 MB</span>
        <span>~24 s to inclusion</span>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 08 The product">
      <h2 className="dk-h">
        Hold to seal. <em>Silence, or a fit.</em>
      </h2>
      <div className="dk-cols3">
        <div>
          <span className="label">Directory</span>
          <p>An index of verified members. A half-seal glyph marks who you sealed for, and only your device can see it.</p>
        </div>
        <div>
          <span className="label">Hold to seal</span>
          <p>A ticket stub showing what goes on chain next to what stays with you. You press and hold, because it can’t be taken back.</p>
        </div>
        <div>
          <span className="label">The reveal</span>
          <p>The halves slam together, the seam inks vermilion, the stamp lands. Only the two of you see it.</p>
        </div>
      </div>
      <p className="dk-kicker">
        Sandbox: the compiled contract runs in your browser with no wallet. Live: Lace on Preview.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 09 Rooms and revenue">
      <h2 className="dk-h">
        Sold to the <em>room, not the person.</em>
      </h2>
      <div className="dk-cols3">
        <div>
          <span className="label">Operators</span>
          <p>Recruiter networks, founder communities, alumni groups and deal clubs run a room and admit verified members.</p>
        </div>
        <div>
          <span className="label">Pricing</span>
          <p>Per room, per seat per month. Placement fees on mutuals in hiring rooms. Members never pay to ask.</p>
        </div>
        <div>
          <span className="label">Wedge</span>
          <p>Passive candidates, the hires recruiters most want and can never reach without leaking.</p>
        </div>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="§ 10 Next">
      <h2 className="dk-h">
        What’s next, <em>plainly.</em>
      </h2>
      <ul className="dk-list">
        <li>
          <strong>Encrypted channel after a match</strong>, opened with the shared point s.
        </li>
        <li>
          <strong>Credential self-admission</strong>: prove an email domain or a signed attestation instead of trusting an operator.
        </li>
        <li>
          <strong>Stable hashing</strong>: move from transientHash to persistentHash over field encodings, to survive upgrades.
        </li>
        <li>
          <strong>Batching</strong>, to blur timing correlation between an envelope and its answer.
        </li>
      </ul>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Thank you" night>
      <div className="dk-cover">
        <h1 className="dk-hero">
          Seal <em>your half.</em>
        </h1>
        <div className="dk-cover-side">
          <Seam seed="41d7c0e2b95a3f86d1c47e20aa" step="mutual" />
          <p className="mono dk-links">
            github.com/0xdopewilly/mutual
            <br />
            contract {short(deployment.contract.address)} · Midnight Preview
          </p>
        </div>
      </div>
    </Slide>
  ),
];

export default function Deck() {
  const print = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('print');
  const [i, setI] = useState(0);
  const [dir, setDir] = useState(1);
  const touch = useRef<number | null>(null);
  const go = useCallback((d: number) => {
    setDir(d);
    setI((v) => Math.min(SLIDES.length - 1, Math.max(0, v + d)));
  }, []);

  useEffect(() => {
    if (print) return;
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) go(1);
      if (['ArrowLeft', 'PageUp'].includes(e.key)) go(-1);
      if (e.key === 'Escape') navigate('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, print]);

  if (print) return <main className="dk dk-print">{SLIDES.map((s, k) => <div key={k}>{s(k + 1)}</div>)}</main>;

  return (
    <main
      className="dk"
      onTouchStart={(e) => (touch.current = e.touches[0]!.clientX)}
      onTouchEnd={(e) => {
        if (touch.current === null) return;
        const dx = e.changedTouches[0]!.clientX - touch.current;
        if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <AnimatePresence mode="popLayout" custom={dir} initial={false}>
        <motion.div
          key={i}
          className="dk-stage"
          custom={dir}
          initial={{ opacity: 0, x: dir * 60 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: dir * -60 }}
          transition={{ duration: 0.55, ease: EASE_OUT }}
        >
          {SLIDES[i]!(i + 1)}
        </motion.div>
      </AnimatePresence>
      <nav className="dk-nav">
        <button className="label" onClick={() => go(-1)} disabled={i === 0}>
          ← Prev
        </button>
        <div className="dk-dots">
          {SLIDES.map((_, k) => (
            <button key={k} className={k === i ? 'is-on' : ''} aria-label={`Slide ${k + 1}`} onClick={() => (setDir(k > i ? 1 : -1), setI(k))} />
          ))}
        </div>
        <button className="label" onClick={() => go(1)} disabled={i === SLIDES.length - 1}>
          Next →
        </button>
      </nav>
    </main>
  );
}
