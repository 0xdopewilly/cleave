import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEngine, type EngineMode } from './engine/useEngine';
import { LivePanel } from './LivePanel';
import type { DirectoryRow, SealStage } from './engine/types';
import { SealSheet } from './SealSheet';
import { Reveal } from './Reveal';
import { ChainSwitch } from '../components/Nav';
import { Arrow } from '../components/Brand';
import { EASE_OUT } from '../lib/motion';
import { Avatar, HalfGlyph, Roll } from './bits';
import { useMedia } from '../lib/media';
import { Onboard } from './Onboard';
import { FirstSteps } from './FirstSteps';
import './app.css';

const SPRING = { type: 'spring', stiffness: 520, damping: 40 } as const;

function Slots({ left }: { left: number }) {
  return (
    <span className="slot-meter" role="img" aria-label={`${left} of 8 halves left`}>
      {Array.from({ length: 8 }, (_, i) => (
        <i key={i} className={i < 8 - left ? 'is-used' : ''} />
      ))}
    </span>
  );
}


type Tab = 'room' | 'you' | 'ledger';
const ICO = { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true } as const;
const TABS: { k: Tab; label: string; title: string; icon: React.ReactNode }[] = [
  {
    k: 'room',
    label: 'Room',
    title: 'Directory',
    icon: (
      <svg {...ICO}>
        <circle cx="7.5" cy="7" r="2.6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M2.8 15.5c.6-2.4 2.4-3.8 4.7-3.8s4.1 1.4 4.7 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M13 4.8a2.4 2.4 0 0 1 0 4.5M14.6 11.9c1.3.5 2.2 1.7 2.6 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    k: 'you',
    label: 'You',
    title: 'Your seat',
    icon: (
      <svg {...ICO}>
        <path d="M9.2 3.2a6.8 6.8 0 0 0 0 13.6z" fill="currentColor" />
        <path d="M10.8 3.2a6.8 6.8 0 0 1 0 13.6z" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    k: 'ledger',
    label: 'Ledger',
    title: 'Ledger',
    icon: (
      <svg {...ICO}>
        <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6.5 7.5h7M6.5 10h7M6.5 12.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
];

// Tab panels slide in the direction you moved, like a native tab view.
const PANEL = {
  enter: (d: number) => ({ x: d * 28, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.42, ease: EASE_OUT } },
  exit: (d: number) => ({ x: d * -20, opacity: 0, transition: { duration: 0.18, ease: [0.65, 0, 0.35, 1] as const } }),
};

export default function AppView() {
  const [mode, setModeState] = useState<EngineMode>(() =>
    new URLSearchParams(window.location.search).get('mode') === 'live' ? 'live' : 'sandbox',
  );
  const setMode = (m: EngineMode) => {
    setModeState(m);
    const u = new URL(window.location.href);
    if (m === 'live') u.searchParams.set('mode', 'live');
    else u.searchParams.delete('mode');
    window.history.replaceState({}, '', u.pathname + u.search);
  };
  const { engine, view, error } = useEngine(mode);
  const [target, setTarget] = useState<DirectoryRow | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const isLive = mode === 'live';
  const joined = isLive ? !!view.live?.joined : !!view.joined;
  const [spectate, setSpectate] = useState(false);
  const [guide, setGuide] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // A match can land after the other side acts, not inside seal(): watch our mutuals and reveal each new one once.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!joined || !view.ready) {
      seen.current = null;
      return;
    }
    if (seen.current === null) {
      seen.current = new Set(view.matches);
      return;
    }
    for (const m of view.matches) {
      if (!seen.current.has(m)) {
        seen.current.add(m);
        setReveal(m);
      }
    }
  }, [joined, view.ready, view.matches]);

  // Someone sealed for you: say so, briefly, without a name (there isn't one to say).
  const lastCount = useRef<number | null>(null);
  useEffect(() => {
    if (!joined || !view.ready) {
      lastCount.current = null;
      return;
    }
    if (lastCount.current !== null && view.sealedForMe > lastCount.current) {
      setToast(view.sealedForMe === 1 ? 'Someone sealed a half for you.' : `${view.sealedForMe} people have sealed for you.`);
      const t = window.setTimeout(() => setToast(null), 4200);
      lastCount.current = view.sealedForMe;
      return () => window.clearTimeout(t);
    }
    lastCount.current = view.sealedForMe;
  }, [joined, view.ready, view.sealedForMe]);

  const onSeal = useCallback(
    async (t: string, stage: (s: SealStage) => void) => {
      if (!engine) throw new Error('Not ready');
      const r = await engine.seal(t, stage);
      if (r.mutualWith) {
        seen.current?.add(r.mutualWith);
        window.setTimeout(() => setReveal(r.mutualWith!), 450);
      }
      return r;
    },
    [engine],
  );

  const me = view.directory.find((d) => d.isYou);
  const showYou = joined;

  // Phones get an app layout: one panel at a time behind a bottom tab bar.
  const mobile = useMedia('(max-width: 760px)');
  const [tab, setTab] = useState<Tab>('room');
  const [dir, setDir] = useState(1);
  const goTab = (t: Tab) => {
    if (t === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setDir(TABS.findIndex((x) => x.k === t) > TABS.findIndex((x) => x.k === tab) ? 1 : -1);
    setTab(t);
    window.scrollTo({ top: 0 });
  };

  const modeSwitch = (
    <div className="room-mode">
      <span className="chip">
        <span className={`pulse-dot${view.ready ? '' : ' is-idle'}`} />
        {isLive ? 'Live room · Midnight Preview' : 'Sandbox room · in this tab'}
      </span>
      <button className="room-mode-sw ulink" onClick={() => setMode(isLive ? 'sandbox' : 'live')}>
        {isLive ? 'Back to Sandbox' : 'Go live on Midnight'}
      </button>
    </div>
  );

  const tools = (
    <div className="app-tools">
      <ChainSwitch />
      {!isLive && joined && (
        <button className="btn sm app-reset" onClick={() => engine?.reset()} disabled={!view.ready || view.busy} aria-label="Start over">
          <svg viewBox="0 0 16 16" width="13" height="13" fill="none" aria-hidden>
            <path d="M2.5 8a5.5 5.5 0 1 0 1.7-3.97M2.5 2.5v3h3" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          <span className="app-reset-t">Start over</span>
        </button>
      )}
    </div>
  );

  const errorEl = error && <p className="app-error mono">Couldn’t start {isLive ? 'Live mode' : 'the contract runtime'}: {error}</p>;
  const liveEl = isLive && <LivePanel engine={engine} view={view} onMutual={(h) => (seen.current?.add(h), setReveal(h))} />;

  const youCard = showYou && (
    <section className="card you-card">
      <div className="card-head">
        <span className="label">You</span>
        <span className="label you-fp mono">key {me ? me.fp : '····'}</span>
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view.me}
          className="you-id"
          initial={{ opacity: 0, x: 12 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -12 }}
          transition={{ duration: 0.3, ease: EASE_OUT }}
        >
          <Avatar handle={view.me} size={44} />
          <div>
            <p className="you-handle" data-seal>
              @{view.me}
            </p>
            <p className="you-role">{me ? `${me.role} · ${me.org}` : ' '}</p>
          </div>
        </motion.div>
      </AnimatePresence>

      <div className="you-stats">
        <div className="you-stat you-inbox">
          <span className="label">Sealed for you</span>
          <Roll value={view.sealedForMe} className="you-big" />
          <p className="you-note">{view.sealedForMe === 0 ? 'Nobody yet, or nobody you’d know about.' : 'Not who. Ever. Unless it’s mutual.'}</p>
        </div>
        <div className="you-stat">
          <span className="label">Halves left</span>
          <span className="you-mid mono">
            <Roll value={view.slotsLeft} /> / 8
          </span>
          <Slots left={view.slotsLeft} />
        </div>
        <div className="you-stat">
          <span className="label">Mutuals</span>
          <span className="you-matches">
            {view.matches.length === 0 ? (
              <span className="dim">None yet</span>
            ) : (
              view.matches.map((m) => (
                <motion.span key={m} className="match-chip" data-seal initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 26 }}>
                  <HalfGlyph state="mutual" /> @{m}
                </motion.span>
              ))
            )}
          </span>
        </div>
      </div>
    </section>
  );

  const seatsCard = !isLive && joined && (
    <details className="card app-seats">
      <summary className="card-head">
        <span className="label">See the room as someone else</span>
        <span className="label dim">sandbox only</span>
      </summary>
      <p className="seats-note">Every member’s device lives in this tab, so you can sit in their seat and see exactly what they see. On Preview you only ever hold your own key.</p>
      <LayoutGroup id="seats">
        <div className="seats">
          {view.seats.map((s) => (
            <button key={s.handle} className={`seat-chip${s.handle === view.me ? ' is-on' : ''}`} onClick={() => engine?.actAs(s.handle)} disabled={!view.ready || view.busy}>
              {s.handle === view.me && <motion.span layoutId="seat-on" className="seat-chip-bg" transition={SPRING} />}
              <span>@{s.handle}</span>
            </button>
          ))}
        </div>
      </LayoutGroup>
    </details>
  );

  const guideEl = joined && guide && view.ready && <FirstSteps view={view} isLive={isLive} onDismiss={() => setGuide(false)} />;
  const watchBanner = isLive && !joined && (
    <div className="watch-banner">
      <span>
        <span className="pulse-dot" /> Watching the live room. Take a seat to seal.
      </span>
      <button className="btn solid sm" onClick={() => setSpectate(false)}>
        Take a seat <Arrow />
      </button>
    </div>
  );
  const toastEl = (
    <AnimatePresence>
      {toast && (
        <motion.div
          className="toast"
          role="status"
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
          onClick={() => setToast(null)}
        >
          <HalfGlyph state="half" />
          <span>
            <b>{toast}</b> Not who. Seal for the people you’d want.
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // A one-line summary of you above the directory on phones. Tapping it opens the You tab.
  const youStrip = showYou && view.ready && (
    <button className="you-strip" onClick={() => goTab('you')}>
      <Avatar handle={view.me} size={36} />
      <span className="you-strip-t">
        <b data-seal>@{view.me}</b>
        <span>
          <Roll value={view.sealedForMe} /> sealed for you · <Roll value={view.slotsLeft} />/8 halves left
        </span>
      </span>
      {view.matches.length > 0 && (
        <span className="status-pill is-mutual">
          <HalfGlyph state="mutual" /> {view.matches.length}
        </span>
      )}
      <svg className="you-strip-go" viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
        <path d="m6 3.5 4.5 4.5L6 12.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );

  const directory = (
    <section className="card dir" aria-label="Directory">
      <div className="card-head dir-top">
        <h2 className="h3">Members</h2>
        <span className="label">{view.ready ? `${view.directory.length} verified` : 'loading'}</span>
      </div>
      <div className="dir-head label">
        <span>Member</span>
        <span className="dir-role-h">Role</span>
        <span className="dir-key">Key</span>
        <span />
      </div>
      {!view.ready && (
        <div className="dir-loading">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="dir-skel" style={{ animationDelay: `${i * 90}ms` }}>
              <i />
              <b />
              <b />
            </div>
          ))}
          <p className="mono dir-loading-t">
            <span className="spin" /> {isLive ? 'Reading the room from Midnight Preview…' : 'Deploying the contract in this tab…'}
          </p>
        </div>
      )}
      {view.directory.map((r, i) => (
        <motion.div
          key={r.handle}
          className={`dir-row${r.isYou ? ' is-you' : ''}${r.mutual ? ' is-mutual' : ''}`}
          initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }}
          animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }}
          transition={{ delay: i * 0.035, duration: 0.5, ease: EASE_OUT }}
        >
          <span className="dir-who">
            <Avatar handle={r.handle} mutual={r.mutual} />
            <span className="dir-who-t">
              <span className="dir-handle">
                <span data-seal>@{r.handle}</span>
                {r.isYou && <span className="you-tag">you</span>}
              </span>
              <span className="dir-role-m">
                {r.role} · {r.org}
              </span>
            </span>
          </span>
          <span className="dir-role">
            {r.role}
            <span className="dim"> · {r.org}</span>
          </span>
          <span className="mono dir-key">{r.fp}</span>
          <span className="dir-act">
            <AnimatePresence mode="popLayout" initial={false}>
              {r.isYou ? null : r.mutual ? (
                <motion.span key="m" className="status-pill is-mutual" initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 24 }}>
                  <HalfGlyph state="mutual" /> Mutual
                </motion.span>
              ) : r.youSealed ? (
                <motion.span key="s" className="status-pill" title="You sealed a half. Only this device can see it." initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
                  <HalfGlyph state="half" /> Sealed
                </motion.span>
              ) : !joined && mobile ? null : (
                <motion.button key="b" className="btn sm dir-seal" onClick={() => setTarget(r)} disabled={view.busy || view.slotsLeft === 0 || !joined} exit={{ scale: 0.8, opacity: 0 }}>
                  Seal <Arrow />
                </motion.button>
              )}
            </AnimatePresence>
          </span>
        </motion.div>
      ))}
      <p className="dir-legend">
        <span>
          <HalfGlyph state="half" /> you sealed a half · only this device knows
        </span>
        <span>
          <HalfGlyph state="mutual" /> mutual
        </span>
      </p>
    </section>
  );

  const feed = (
    <section className="feed">
      <div className="feed-head">
        <div>
          <span className="eyebrow">
            Ledger <span className="n">· verbatim</span>
          </span>
          <h2 className="h2 feed-title">What the chain saw</h2>
        </div>
        <div className="feed-stats">
          <span className="chip">
            <Roll value={view.stats.members} /> members
          </span>
          <span className="chip">
            <Roll value={view.stats.signals} /> halves
          </span>
          <span className="chip is-mutual">
            <Roll value={view.stats.matches} /> mutuals
          </span>
        </div>
      </div>
      <div className="feed-cols label">
        <span>Block</span>
        <span>Circuit</span>
        <span>Public values</span>
      </div>
      <ol className="feed-list">
        <AnimatePresence initial={false}>
          {view.feed.slice(0, mobile ? 24 : 14).map((f) => (
            <motion.li
              key={f.id}
              className={`feed-item${f.mine ? ' is-mine' : ''}`}
              layout="position"
              initial={{ opacity: 0, clipPath: 'inset(0 100% 0 0)' }}
              animate={{ opacity: 1, clipPath: 'inset(0 0% 0 0)' }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.6, ease: EASE_OUT }}
            >
              <span className="mono feed-block">#{f.block.toLocaleString()}</span>
              <span className={`feed-circuit is-${f.circuit}`}>{f.circuit}</span>
              <span className="feed-bits mono">
                {f.bits.length === 0
                  ? 'state update'
                  : f.bits.map((b, i) => (
                      <span key={i} className="feed-bit">
                        <span className="dim">{b.label}</span> {b.hex}
                      </span>
                    ))}
              </span>
              {f.mine && <span className="feed-mine">yours · only you can tell</span>}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <p className="feed-note">
        {isLive
          ? 'Live: Cleave’s open room on Midnight Preview, read from the indexer every few seconds. Each move is a real zero-knowledge proof and a real transaction.'
          : 'Sandbox: the compiled Cleave contract running in this tab through compact-runtime. Same circuits, same asserts. No proofs, no chain, no wallet.'}
      </p>
    </section>
  );

  if (!joined && !(isLive && spectate)) {
    return <Onboard mode={mode} setMode={setMode} engine={engine} view={view} error={error} onWatch={() => setSpectate(true)} />;
  }

  if (mobile) {
    const title = TABS.find((t) => t.k === tab)!.title;
    return (
      <main className="app is-mobile">
        <div className="wrap">
          <header className="m-head">
            <div className="m-head-row">
              <span className="eyebrow">
                Room 01 <span className="n">· Hiring</span>
              </span>
              <span className={`m-live mono${view.ready ? ' is-ready' : ''}`}>
                <span className={`pulse-dot${view.ready ? '' : ' is-idle'}`} />
                {isLive ? 'Live' : 'Sandbox'}
                {view.ready && <span className="dim"> · #{view.block.toLocaleString()}</span>}
              </span>
            </div>
            <div className="m-title-wrap">
              <AnimatePresence mode="popLayout" initial={false} custom={dir}>
                <motion.h1
                  key={title}
                  className="app-title m-title"
                  custom={dir}
                  initial={{ y: '100%', opacity: 0 }}
                  animate={{ y: '0%', opacity: 1 }}
                  exit={{ y: '-100%', opacity: 0 }}
                  transition={{ duration: 0.45, ease: EASE_OUT }}
                >
                  {title}
                </motion.h1>
              </AnimatePresence>
            </div>
            {modeSwitch}
          </header>
          {errorEl}

          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div
              key={tab}
              className="m-panel"
              custom={dir}
              variants={PANEL}
              initial="enter"
              animate="center"
              exit="exit"
            >
              {tab === 'room' && (
                <>
                  {watchBanner}
                  {liveEl}
                  {guideEl}
                  {youStrip}
                  {directory}
                </>
              )}
              {tab === 'you' && (
                <>
                  {youCard || <p className="m-empty">Take a seat in the room to get your own counts here.</p>}
                  {seatsCard}
                  {tools}
                </>
              )}
              {tab === 'ledger' && feed}
            </motion.div>
          </AnimatePresence>
        </div>

        {toastEl}
        <nav className="tabbar" aria-label="App">
          {TABS.map((t) => (
            <button key={t.k} className={`tab${tab === t.k ? ' is-on' : ''}`} onClick={() => goTab(t.k)} aria-current={tab === t.k ? 'page' : undefined}>
              {tab === t.k && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
              <span className="tab-ico">{t.icon}</span>
              <span className="tab-t">{t.label}</span>
              {t.k === 'you' && view.matches.length > 0 && <span className="tab-dot" />}
            </button>
          ))}
        </nav>

        <SealSheet target={target} slotsLeft={view.slotsLeft} onClose={() => setTarget(null)} onSeal={onSeal} live={isLive ? { stage: view.live?.txStage, since: view.live?.txSince } : undefined} />
        <Reveal me={view.me} them={reveal} block={view.block} onClose={() => setReveal(null)} />
      </main>
    );
  }

  return (
    <main className="app">
      <div className="wrap">
        <header className="app-head">
          <div className="app-head-main">
            <span className="eyebrow">
              Room 01 <span className="n">· Hiring</span>
            </span>
            <h1 className="app-title">Directory</h1>
            <p className="app-sub">
              Seal a half for anyone in the room. They learn a count, never a name. You both find out only if it’s mutual.
            </p>
          </div>
          <div className="app-head-side">
            {modeSwitch}
            {tools}
          </div>
        </header>

        {errorEl}
        {watchBanner}
        {liveEl}

        <div className={`app-grid${showYou ? '' : ' no-side'}`}>
          {showYou && (
            <aside className="app-side">
              {guideEl}
              {youCard}
              {seatsCard}
            </aside>
          )}
          {directory}
        </div>
        {toastEl}

        {feed}
      </div>

      <SealSheet target={target} slotsLeft={view.slotsLeft} onClose={() => setTarget(null)} onSeal={onSeal} live={isLive ? { stage: view.live?.txStage, since: view.live?.txSince } : undefined} />
      <Reveal me={view.me} them={reveal} block={view.block} onClose={() => setReveal(null)} />
    </main>
  );
}
