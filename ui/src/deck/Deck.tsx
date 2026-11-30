import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { navigate } from '../lib/router';
import './deck.css';

// The pitch deck, in the site's Night palette and type. Arrow keys, swipe or
// click to move between slides. `?print` lays every slide out as a 16:9 page
// for the PDF export.

const short = (h: string, tail = 6) => `${h.slice(0, 8)}…${h.slice(-tail)}`;

/** The v2 open room on Preview. */
const ROOM = '7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a';
/** Test count, kept in step with the landing page (ui/src/landing/Midnight.tsx). */
const TESTS = '299';
const TEST_FILES = '17';

// The v2 room's human match, then the in-place upgrade and the first stamp:
// EVIDENCE.md, "A human match on v2" and "Stamps". Fees are the indexer's paidFees, in DUST.
const RUN = [
  { b: 290758, c: 'admit', what: 'A new member joins from a browser, through Lace', fee: '0.49', h: '28708c7b3a2b93c4747051d0d70ab742e834fad6e8689a9e1058088f05ada670' },
  { b: 291528, c: 'signal', what: 'They seal for @acme. A résumé waits on their device.', fee: '0.29', h: '2ea51bd2a7349e5087eed327d61028079a630a451f6799dd22843bf246b8742a' },
  { b: 292010, c: 'signal', what: '@acme seals back', fee: '0.29', h: 'cb8201175b195be56859b89a7ad657b9c2a30219bc0eccc77ac25389abdd98be' },
  { b: 292014, c: 'respond', what: '@acme’s client answers the waiting envelope', fee: '0.26', h: '2b46214d869d88a1ebfe11c11a57eaf06b0a3e66ca8b2ffcd79f56958172fc16' },
  { b: 292040, c: 'confirm', what: 'The browser records the match', fee: '0.33', h: '6ac88f02edeeaa5298c31c9962cd0897505352ae595bc4a2d4d783c4857c9098', m: true },
  { b: 292051, c: 'leaveNote', what: 'The browser’s note, carrying its sealed résumé', fee: '0.26', h: 'f31cdb2bf823225f5d44ff08715539546006d17b4ff9c005d992f3e6bb4c6184' },
  { b: 292098, c: 'leaveNote', what: '@acme’s note back, carrying a sealed role brief', fee: '0.26', h: '9b6c91c567207a1caf7c29364372c71f601395c223710ab9ca09c02948994e4f' },
  { b: 293463, c: 'ContractUpdate', what: 'Maintenance update adds stamp. Same address.', fee: '0.92', h: '8b00268b30060a987a0ec2d4135be60e0c28a4e84c6503a35d0074a9e6af84f0' },
  { b: 293509, c: 'stamp', what: '@acme stamps its role brief', fee: '0.26', h: '000a5ff01aa9cc4d446d41924454f0e08ecacbd7d6105c9e1a7a906d0dbd00ba', m: true },
];

// Who sees what (slide 6). Each row: the event, then what each seat learns.
const SEATS = ['You', 'Them', 'Chain', 'Everyone'];
const SEES: [string, string, string, string, string][] = [
  ['You sealed for @acme', 'yes', 'a count', 'envelope', 'a move'],
  ['Who sealed for you', 'a count', '—', 'tags', '—'],
  ['Both sealed', '✓ @acme', '✓ you', 'match id', 'a match'],
  ['Never returned', 'only you', 'not alone *', 'not readable', 'not readable'],
  ['Which member acted', 'you', 'unknown', 'membership proof', 'unknown, except by timing'],
];

// What needs privacy (slide 7): the thing, who can see it, and why. The last row is the public one.
const WHY: [string, string, string][] = [
  ['Who you sealed for', 'Only you. The other person learns it only by sealing for you too.', 'Asking first is the risk. A one-sided ask must leave no trace, even for the person it was about.'],
  ['Who matched with whom', 'Only the two of them. Anyone can see that a match happened.', 'A room can show it is alive without showing who is talking.'],
  ['Notes, files and messages after a match', 'Only the pair. Outsiders see fixed-size ciphertext.', 'What comes next is between the two people.'],
  ['A stamp of a file', 'Only the pair can tell who stamped which file. Anyone can see that someone in a match stamped something.', 'A record you choose to make, when deniable chat isn’t enough.'],
  ['Handles and profiles', 'Everyone in the room.', 'Public on purpose: you need someone to pick.'],
];

/** The mark, large: a disc cut in half. Apart on the cover, closed and vermilion once it's mutual. */
function Disc({ step }: { step: 'apart' | 'mutual' }) {
  const apart = step === 'apart';
  return (
    <svg viewBox="-150 -120 300 240" className={`dk-disc is-${step}`} aria-hidden>
      <g transform={apart ? 'translate(-34 -10) rotate(-8 -50 0)' : undefined}>
        <path d="M -2 -100 A 100 100 0 0 0 -2 100 Z" className="dk-half" />
      </g>
      <g transform={apart ? 'translate(34 10) rotate(8 50 0)' : undefined}>
        <path d="M 2 -100 A 100 100 0 0 1 2 100 Z" className="dk-half" />
      </g>
      {!apart && <line x1="0" y1="-100" x2="0" y2="100" className="dk-cut" />}
    </svg>
  );
}

function Slide({ n, kicker, children, night = false, dense = false }: { n: number; kicker: string; children: ReactNode; night?: boolean; dense?: boolean }) {
  // `night` keeps its old name but now flips a slide to the Day palette, for rhythm against the dark deck.
  // `dense` tightens the vertical rhythm for the slides that carry a table.
  return (
    <section className={`dk-slide${night ? ' is-light' : ''}${dense ? ' is-dense' : ''}`}>
      <header className="dk-top">
        <span className="dk-brand">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden>
            <path d="M11 2.5a9.5 9.5 0 0 0 0 19z" fill="currentColor" transform="translate(0 -1.4)" />
            <path d="M13 2.5a9.5 9.5 0 0 1 0 19z" fill="currentColor" transform="translate(0 1.4)" />
          </svg>
          Cleave
        </span>
        <span className="dk-kick mono">{kicker}</span>
        <span className="dk-n mono">
          {String(n).padStart(2, '0')} <span>/ {SLIDES.length}</span>
        </span>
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
          <Disc step="apart" />
          <p className="label">Double-blind interest matching on Midnight</p>
        </div>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="The problem">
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
    <Slide n={n} kicker="The insight">
      <h2 className="dk-h">
        Interest is information.
        <br />
        <em>One-sided interest must be unprovable.</em>
      </h2>
      <p className="dk-lead">
        The only fair way to ask is in a way that can’t be heard unless the other person is already asking back. In Cleave, a
        one-sided ask leaves no trace for its target, the operator or us, each acting alone.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Why the obvious design fails">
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
    <Slide n={n} kicker="The protocol">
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
          <p>The second sealer answers H(2, X, sk·X, s) for each envelope X addressed to them. The first sealer’s client confirms, and H(5, s) is recorded.</p>
        </li>
      </ol>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Who sees what">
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
          {SEES.map(([what, ...cells]) => (
            <tr key={what}>
              <td>{what}</td>
              {cells.map((c, k) => (
                <td key={k} data-label={SEATS[k]} className={c.startsWith('✓') ? 'is-m' : k === 2 && c !== 'not readable' ? 'mono' : undefined}>
                  {c}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="label dk-note">
        * A target acting alone learns a count, never who. With a second key or a helper, they can test a seal (L1 in the threat model). Timing is L4.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="What needs privacy" night dense>
      <h2 className="dk-h is-sm">
        Four things are private.
        <br />
        <em>The rest is public on purpose.</em>
      </h2>
      <table className="dk-table dk-why">
        <colgroup>
          <col style={{ width: '25%' }} />
          <col style={{ width: '37.5%' }} />
          <col style={{ width: '37.5%' }} />
        </colgroup>
        <thead>
          <tr>
            <th />
            <th>Who can see it</th>
            <th>Why</th>
          </tr>
        </thead>
        <tbody>
          {WHY.map(([what, who, why], k) => (
            <tr key={what} className={k === WHY.length - 1 ? 'is-public' : undefined}>
              <td>{what}</td>
              <td data-label="Who can see it">{who}</td>
              <td data-label="Why">{why}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="label dk-note">
        Also public: counts of members, seals and matches, and which circuit ran and when. No server holds a table of who sealed for whom.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Built on Midnight">
      <h2 className="dk-h is-sm">
        Seven circuits.
        <br />
        <em>Every rule in zero knowledge.</em>
      </h2>
      <div className="dk-grid is-4">
        {[
          ['Jubjub in-circuit', 'ecMulGenerator / ecMul: authorship and answers are proven, not trusted'],
          ['HistoricMerkleTree<10>', 'anonymous membership for sender and target; past roots stay valid'],
          ['Set nullifiers', '8 slots per member, one seal per pair'],
          ['Witnesses + disclose', 'keys, targets and one-time keys never leave the device'],
          ['Map · Set', <>stealth envelopes, answers that name their envelope, match ids, notes and stamps at <span className="dk-nw">pair-only</span> indexes</>],
          ['Domain tags 1–8', 'transientHash over field coordinates: inbox, answer, slot, pair, match, note, profile, stamp'],
          ['Maintenance authority', <>stamp added to the live room in place: one ContractUpdate, same address, six keys <span className="dk-nw">byte-identical</span></>],
          ['Preview · Lace · indexer', 'real proofs on chain, ledger decoded in the browser'],
        ].map(([a, b]) => (
          <div key={a as string} className={`dk-cell${a === 'Maintenance authority' ? ' is-new' : ''}`}>
            <strong className="mono">{a}</strong>
            <p>{b}</p>
          </div>
        ))}
      </div>
      <div className="dk-k mono">
        {['admit', 'signal', 'respond', 'confirm', 'leaveNote', 'setProfile', 'stamp'].map((c) => (
          <span key={c} className={c === 'stamp' ? 'is-m' : undefined}>
            {c}
          </span>
        ))}
        <span className="is-plain">
          Compact language 0.28 (toolchain 0.36.1) · proof server 9.0.2 · {TESTS} tests in {TEST_FILES} files
        </span>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Proof on Preview" night dense>
      <h2 className="dk-h is-sm is-wide">
        A human match on v2. <em>Then the first stamp.</em>
      </h2>
      <table className="dk-table dk-proof">
        <thead>
          <tr>
            <th>Block</th>
            <th>Call</th>
            <th>What happened</th>
            <th>Tx</th>
            <th>DUST</th>
          </tr>
        </thead>
        <tbody>
          {RUN.map((t) => (
            <tr key={t.h}>
              <td className="mono" data-label="Block">
                #{t.b.toLocaleString('en-US')}
              </td>
              <td className={`mono${t.m ? ' is-m' : ''}`} data-label="Call">
                {t.c}
              </td>
              <td>{t.what}</td>
              <td className="mono" data-label="Tx">
                {short(t.h)}
              </td>
              <td className="mono" data-label="DUST">
                {t.fee}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="dk-lead dk-small">
        The human was the founder, @dappest, in a browser through Lace. @acme is a cast member run by our script. Nobody outside the project has
        matched yet. All nine show SUCCESS on the Preview indexer; one command in EVIDENCE.md checks them.
      </p>
      <div className="dk-k mono">
        <span>room {short(ROOM, 4)}</span>
        <span>admit · signal 24.6–24.7 MB</span>
        <span>respond · confirm 4.2 MB</span>
        <span>leaveNote · setProfile · stamp 2.1 MB</span>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="The product">
      <h2 className="dk-h">
        Hold to seal. <em>Silence, or a fit.</em>
      </h2>
      <div className="dk-cols3">
        <div>
          <span className="label">Directory</span>
          <p>Verified members with public profiles. A <span className="dk-nw">half-disc</span> marks who you sealed for, and only your device can see it.</p>
        </div>
        <div>
          <span className="label">Hold to seal</span>
          <p>A sheet showing what goes on chain next to what stays with you. You press and hold, because it can’t be taken back.</p>
        </div>
        <div>
          <span className="label">The reveal</span>
          <p>The two halves of the mark close on a spring and a vermilion seam floods the disc. Only the two of you see it.</p>
        </div>
      </div>
      <div className="dk-band">
        <span className="label">No wallet where none is needed</span>
        <div className="dk-band-cols">
          <p>
            <strong>No wallet, no DUST:</strong> browsing a room, the Sandbox (the whole contract in your browser), conversations, and checking a
            stamp.
          </p>
          <p>
            <strong>A wallet only writes:</strong> join, seal, leave a note, stamp. Your member key is not your wallet; Lace only proves and pays the
            fee.
          </p>
          <p>
            <strong>Next:</strong> the room pays its members’ fees, so they need no NIGHT or DUST. Then proofs in the browser.
          </p>
        </div>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="After a match">
      <h2 className="dk-h">
        What comes next
        <br />
        <em>is between the two of you.</em>
      </h2>
      <ol className="dk-steps">
        <li>
          <span className="mono">04 · 05 · on chain</span>
          <strong>Note</strong>
          <p>
            One sealed note each, at an index only the pair can compute. It can carry one PDF or Word file up to 2{'\u00a0'}MB, such as a résumé,
            sealed for the pair.
          </p>
        </li>
        <li>
          <span className="mono">06 · off chain</span>
          <strong>Talk</strong>
          <p>
            End-to-end encrypted conversations, as long as you like, carried by public Nostr relays. Free: no wallet, no DUST, no Lace approval.
            Deniable on purpose.
          </p>
        </li>
        <li>
          <span className="mono">07 · on chain · opt-in</span>
          <strong>Stamp</strong>
          <p>
            Stamp on chain, for when deniable isn’t enough: an offer letter, a signed agreement. Not deniable. Only the pair can check who stamped
            which file.
          </p>
        </li>
      </ol>
      <p className="label dk-note">
        Outsiders see fixed-size ciphertext, and that someone in a match stamped something. Not who, and not which file.
      </p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Rooms and revenue">
      <h2 className="dk-h">
        Sold to the <em>room, not the person.</em>
      </h2>
      <div className="dk-plans">
        <div>
          <span className="label">Trial</span>
          <strong className="dk-price">Free</strong>
          <p>One room up to 50 members, fees covered. For trying it out: a room this small leaks through timing.</p>
        </div>
        <div>
          <span className="label">Community</span>
          <strong className="dk-price">
            $49 <small>a month</small>
          </strong>
          <p>Up to 1,024 members, the contract’s limit. Paid by the community.</p>
        </div>
        <div>
          <span className="label">Event</span>
          <strong className="dk-price">
            $299 <small>per event</small>
          </strong>
          <p>Up to 1,024 people, open 30 days. Paid by the organiser or a sponsor.</p>
        </div>
        <div className="is-good">
          <span className="label">Hiring</span>
          <strong className="dk-price">
            $100 <small>per mutual match</small>
          </strong>
          <p>The first 3 are free, and an operator pays at most $1,000 a month. Paid by the employer or talent network.</p>
        </div>
      </div>
      <div className="dk-band-cols dk-facts">
        <p>
          <strong>Members never pay.</strong> A payment would tie a card or a wallet to a seat.
        </p>
        <p>
          <strong>No token.</strong> Operators pay in dollars. The room’s price covers its members’ fees.
        </p>
        <p>
          <strong>Untested prices.</strong> Pilots are free until sponsored fees work and Cleave is on mainnet.
        </p>
      </div>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Next 90 days">
      <h2 className="dk-h">
        Next 90 days, <em>plainly.</em>
      </h2>
      <ul className="dk-list">
        <li>
          <strong>December:</strong> the Wave 3 submission, three pilots (team formation, hiring, a standing room) and sponsored fees on Preview.
        </li>
        <li>
          <strong>December to January:</strong> an operator console to open private rooms, admit members and bill from{' '}
          <span className="mono">matchCount</span>. Then joining by credential, such as an email domain.
        </li>
        <li>
          <strong>By the end of February:</strong> one hiring room on mainnet with sponsored fees, run by a named operator.
        </li>
        <li>
          <strong>Build Club:</strong> we intend to apply to Midnight’s Build Club for its next cohort, to take Cleave from Preview to a first paying
          hiring room.
        </li>
      </ul>
      <p className="label dk-note">Not proven yet: that operators want rooms, that anyone will pay, and that members will set up a wallet.</p>
    </Slide>
  ),
  (n) => (
    <Slide n={n} kicker="Thank you" night>
      <div className="dk-cover">
        <h1 className="dk-hero">
          Seal <em>your half.</em>
        </h1>
        <div className="dk-cover-side">
          <Disc step="mutual" />
          <p className="mono dk-links">
            <a href="https://cleave-midnight.vercel.app/">cleave-midnight.vercel.app</a>
            <br />
            <a href="https://github.com/0xdopewilly/cleave" target="_blank" rel="noreferrer">
              github.com/0xdopewilly/cleave
            </a>
            <br />
            <a href="https://youtu.be/IZ3ViNP6Efk" target="_blank" rel="noreferrer">
              youtu.be/IZ3ViNP6Efk
            </a>{' '}
            · the film
            <br />
            <a href="https://github.com/0xdopewilly/cleave/blob/main/EVIDENCE.md#v2-on-preview" target="_blank" rel="noreferrer">
              room {short(ROOM, 4)}
            </a>{' '}
            · Midnight Preview
          </p>
        </div>
      </div>
    </Slide>
  ),
];

/** The slide a URL points at: /deck#3 is the third slide. */
function slideFromHash(): number {
  const n = Number.parseInt(window.location.hash.slice(1), 10);
  return Number.isFinite(n) ? Math.min(SLIDES.length, Math.max(1, n)) - 1 : 0;
}

// Slides are laid out at no less than 1440 x 900 px (the PDF export is 1600 x 900) and scaled to fill the window, so
// they hold together at any desktop size: one axis is exactly the design size, the other gets the extra room.
// Phones, and windows where that scale would make text too small to read, get a reflowed, scrolling layout instead.
const DESIGN_W = 1440;
const DESIGN_H = 900;
type Fit = { compact: true } | { compact: false; s: number; w: number; h: number };

function measure(): Fit {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const s = Math.min(vw / DESIGN_W, vh / DESIGN_H);
  if (vw <= 820 || vh <= 560 || s < 0.66) return { compact: true };
  return { compact: false, s, w: vw / s, h: vh / s };
}

function useFit(): Fit {
  const [fit, setFit] = useState<Fit>(measure);
  useEffect(() => {
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setFit(measure()));
    };
    window.addEventListener('resize', on);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', on);
    };
  }, []);
  return fit;
}

/** Whether `el`, or a box around it inside the slide, can scroll sideways right now. */
function scrollsSideways(el: Element | null): boolean {
  for (; el && !el.classList.contains('dk-slide'); el = el.parentElement) {
    if (el.scrollWidth > el.clientWidth + 1 && /auto|scroll/.test(getComputedStyle(el).overflowX)) return true;
  }
  return false;
}

/** The room the nav pill takes at the bottom of the window, in screen px: its 58 px, its 20 px offset, and a gap. */
const NAV_SPACE = 88;

export default function Deck() {
  const print = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('print');
  const [i, setI] = useState(slideFromHash);
  const [dir, setDir] = useState(1);
  const fit = useFit();
  const touch = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => {
    document.title = 'Deck · Cleave';
    return () => void (document.title = 'Cleave: shoot your shot');
  }, []);
  const go = useCallback((d: number) => {
    setDir(d);
    setI((v) => Math.min(SLIDES.length - 1, Math.max(0, v + d)));
  }, []);
  const at = useRef(i);
  at.current = i;
  const jump = useCallback((k: number) => {
    setDir(k >= at.current ? 1 : -1);
    setI(k);
  }, []);

  // Each slide has its own address (#1 to #14): a refresh, or a shared link, opens the same slide. replaceState keeps
  // the Back button for leaving the deck rather than stepping through every slide.
  useEffect(() => {
    if (print) return;
    const want = `#${i + 1}`;
    if (window.location.hash !== want) history.replaceState(history.state, '', want);
  }, [i, print]);
  // index.html names the home page as canonical; the deck is its own page.
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    if (!link) return;
    const home = link.href;
    link.href = `${new URL(home).origin}/deck`;
    return () => void (link.href = home);
  }, []);
  useEffect(() => {
    if (print) return;
    const onHash = () => jump(slideFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, [jump, print]);

  useEffect(() => {
    if (print) return;
    const onKey = (e: KeyboardEvent) => {
      // Space on a focused button or link presses it; don't also turn the page.
      if (e.key === ' ' && (e.target as HTMLElement)?.closest?.('button, a')) return;
      if (['ArrowRight', 'PageDown', ' '].includes(e.key)) go(1);
      if (['ArrowLeft', 'PageUp'].includes(e.key)) go(-1);
      if (e.key === 'Home') jump(0);
      if (e.key === 'End') jump(SLIDES.length - 1);
      if (e.key === 'Escape') navigate('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [go, jump, print]);

  if (print)
    return (
      <main className="dk dk-print">
        {SLIDES.map((s, k) => (
          <div key={k}>{s(k + 1)}</div>
        ))}
      </main>
    );

  const style = fit.compact
    ? undefined
    : ({
        width: fit.w,
        height: fit.h,
        transform: `scale(${fit.s})`,
        // Kept in screen px however far the slide is scaled: room for the nav pill, and the smallest text size.
        '--dk-pb': `${Math.max(64, NAV_SPACE / fit.s)}px`,
        '--dk-min': `${11 / fit.s}px`,
      } as React.CSSProperties);

  return (
    <main
      className={`dk ${fit.compact ? 'is-compact' : 'is-fit'}`}
      onTouchStart={(e) => {
        // A swipe that starts on something that scrolls sideways (a wide table) is for that, not for turning the page.
        const t = e.touches[0]!;
        touch.current = scrollsSideways(e.target as Element) ? null : { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const from = touch.current;
        touch.current = null;
        if (!from) return;
        const t = e.changedTouches[0]!;
        const dx = t.clientX - from.x;
        const dy = t.clientY - from.y;
        // Clearly sideways only: a vertical scroll through a long slide never turns it.
        if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(dy)) go(dx < 0 ? 1 : -1);
      }}
    >
      <AnimatePresence mode="popLayout" custom={dir} initial={false}>
        <motion.div
          key={i}
          className="dk-stage"
          custom={dir}
          initial={{ x: dir * 48, opacity: 0, clipPath: dir > 0 ? 'inset(0 0 0 12%)' : 'inset(0 12% 0 0)' }}
          animate={{ x: 0, opacity: 1, clipPath: 'inset(0 0% 0 0%)' }}
          exit={{ x: dir * -32, opacity: 0, transition: { duration: 0.3, ease: [0.65, 0, 0.35, 1] } }}
          transition={{ duration: 0.6, ease: EASE_OUT }}
        >
          <div className="dk-fit" style={style}>
            {SLIDES[i]!(i + 1)}
          </div>
        </motion.div>
      </AnimatePresence>
      <nav className="dk-nav" aria-label="Slides">
        <button className="dk-arrow" onClick={() => go(-1)} disabled={i === 0} aria-label="Previous slide">
          <svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden>
            <path d="M10 6H2M5.5 2.5 2 6l3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {fit.compact ? (
          <span className="dk-count mono" aria-live="polite">
            {String(i + 1).padStart(2, '0')} <span>/ {SLIDES.length}</span>
          </span>
        ) : (
          <div className="dk-dots">
            {SLIDES.map((_, k) => (
              <button key={k} className={k === i ? 'is-on' : k < i ? 'is-past' : ''} aria-label={`Slide ${k + 1}`} aria-current={k === i ? 'step' : undefined} onClick={() => jump(k)}>
                {k === i && <motion.span layoutId="dk-dot" className="dk-dot-on" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              </button>
            ))}
          </div>
        )}
        <button className="dk-arrow" onClick={() => go(1)} disabled={i === SLIDES.length - 1} aria-label="Next slide">
          <svg viewBox="0 0 12 12" width="12" height="12" fill="none" aria-hidden>
            <path d="M2 6h8M6.5 2.5 10 6l-3.5 3.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </nav>
    </main>
  );
}
