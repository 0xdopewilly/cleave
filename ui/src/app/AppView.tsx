import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEngine, type EngineMode } from './engine/useEngine';
import { LivePanel } from './LivePanel';
import type { DirectoryRow, SealStage } from './engine/types';
import { SealSheet } from './SealSheet';
import { Reveal } from './Reveal';
import { SplitFlap } from '../components/SplitFlap';
import { Scramble } from '../lib/Scramble';
import { EASE_OUT } from '../lib/motion';
import './app.css';

function Slots({ left }: { left: number }) {
  return (
    <span className="slots" aria-label={`${left} of 8 halves left`}>
      {Array.from({ length: 8 }, (_, i) => (
        <motion.i key={i} className={i < 8 - left ? 'is-used' : ''} layout transition={{ duration: 0.4, ease: EASE_OUT }} />
      ))}
    </span>
  );
}

function Glyph({ row }: { row: DirectoryRow }) {
  if (row.mutual) return <span className="glyph is-mutual" title="Mutual" aria-label="Mutual" />;
  if (row.youSealed) return <span className="glyph is-half" title="You sealed a half. Only you can see this." aria-label="You sealed a half" />;
  return <span className="glyph" aria-hidden />;
}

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
  const joined = !isLive || !!view.live?.joined;

  // On Live, a match usually lands after the other side acts, not inside seal().
  // So watch our own mutuals and reveal each new one once.
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!isLive || !view.ready || !view.live?.joined) return;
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
  }, [isLive, view.ready, view.matches, view.live?.joined]);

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

  return (
    <main className="night app">
      <div className="wrap">
        <header className="app-head">
          <div>
            <span className="label">Room 01 — Hiring · {isLive ? 'Live on Midnight Preview' : 'Sandbox'}</span>
            <h1 className="app-title">
              The <em>directory.</em>
            </h1>
          </div>
          <div className="app-head-side">
            <div className="mode-switch" role="tablist" aria-label="Mode">
              {(['sandbox', 'live'] as const).map((m) => (
                <button key={m} role="tab" aria-selected={mode === m} className={`mode-opt${mode === m ? ' is-on' : ''}`} onClick={() => setMode(m)}>
                  {mode === m && <motion.span layoutId="mode-pill" className="mode-opt-bg" transition={{ type: 'spring', stiffness: 520, damping: 40 }} />}
                  <span>{m === 'sandbox' ? 'Sandbox · in this tab' : 'Live · Preview + Lace'}</span>
                </button>
              ))}
            </div>
            {!isLive && (
              <button className="label app-reset" onClick={() => engine?.reset()} disabled={!view.ready || view.busy}>
                Reset room ↺
              </button>
            )}
          </div>
        </header>

        {error && <p className="app-error mono">Couldn’t start {isLive ? 'Live mode' : 'the contract runtime'}: {error}</p>}
        {isLive && <LivePanel engine={engine} view={view} onMutual={(h) => (seen.current?.add(h), setReveal(h))} />}

        <div className="app-grid">
          <aside className="app-side">
            <section className="card you-card">
              <span className="label">Your half</span>
              <AnimatePresence mode="wait">
                <motion.div key={view.me} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.35, ease: EASE_OUT }}>
                  <p className="you-handle" data-seal>
                    @{view.me}
                  </p>
                  <p className="you-role">{me ? `${me.role} · ${me.org}` : ' '}</p>
                  <p className="mono you-fp">key {me ? me.fp : '····'}</p>
                </motion.div>
              </AnimatePresence>

              <div className="you-inbox">
                <span className="label">Sealed for you</span>
                <SplitFlap value={String(view.sealedForMe)} length={2} start={view.ready} />
                <p className="you-inbox-note">{view.sealedForMe === 0 ? 'Nobody yet. Or nobody you’d know about.' : 'Not who. Ever. Unless it’s mutual.'}</p>
              </div>

              <div className="you-row">
                <span className="label">Halves left</span>
                <Slots left={view.slotsLeft} />
              </div>

              <div className="you-row">
                <span className="label">Mutuals</span>
                <span className="you-matches">
                  {view.matches.length === 0 ? (
                    <span className="muted">None yet</span>
                  ) : (
                    view.matches.map((m) => (
                      <span key={m} className="match-chip" data-seal>
                        @{m}
                      </span>
                    ))
                  )}
                </span>
              </div>
            </section>

            {!isLive && (
            <section className="card seats-card">
              <span className="label">Act as · sandbox only</span>
              <p className="seats-note">Every seat’s device lives in this tab, so you can play both sides. On Preview you hold one key.</p>
              <LayoutGroup id="seats">
                <div className="seats">
                  {view.seats.map((s) => (
                    <button key={s.handle} className={`seat-chip${s.handle === view.me ? ' is-on' : ''}`} onClick={() => engine?.actAs(s.handle)} disabled={!view.ready || view.busy}>
                      {s.handle === view.me && <motion.span layoutId="seat-on" className="seat-chip-bg" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                      <span>@{s.handle}</span>
                    </button>
                  ))}
                </div>
              </LayoutGroup>
            </section>
            )}
          </aside>

          <section className="app-main">
            <div className="dir">
              <div className="dir-head label">
                <span>№</span>
                <span>Member</span>
                <span>Role</span>
                <span className="dir-key">Key</span>
                <span />
              </div>
              {!view.ready && (
                <div className="dir-loading">
                  <Scramble text={isLive ? "Reading the room from Midnight Preview…" : "Deploying the contract in this tab…"} className="mono" />
                </div>
              )}
              {view.directory.map((r, i) => (
                <motion.div
                  key={r.handle}
                  className={`dir-row${r.isYou ? ' is-you' : ''}${r.mutual ? ' is-mutual' : ''}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: i * 0.04, duration: 0.5, ease: EASE_OUT }}
                >
                  <span className="mono dir-n">{String(i + 1).padStart(2, '0')}</span>
                  <span className="dir-who">
                    <Glyph row={r} />
                    <span data-seal>@{r.handle}</span>
                    {r.isYou && <span className="label dir-you">you</span>}
                  </span>
                  <span className="dir-role">
                    {r.role}
                    <span className="muted"> · {r.org}</span>
                  </span>
                  <span className="mono dir-key">{r.fp}</span>
                  <span className="dir-act">
                    {r.isYou ? null : r.mutual ? (
                      <span className="dir-status is-mutual">Mutual</span>
                    ) : r.youSealed ? (
                      <span className="dir-status">Sealed</span>
                    ) : (
                      <button className="seal-btn" onClick={() => setTarget(r)} disabled={view.busy || view.slotsLeft === 0 || !joined}>
                        Seal <span aria-hidden>→</span>
                      </button>
                    )}
                  </span>
                </motion.div>
              ))}
            </div>
            <p className="label dir-legend">
              <span className="glyph is-half" /> you sealed a half · only this device can see it &nbsp;&nbsp; <span className="glyph is-mutual" /> mutual
            </p>
          </section>
        </div>

        <section className="feed">
          <div className="feed-head">
            <div>
              <span className="label">What the chain saw</span>
              <h2 className="feed-title">
                The ledger, <em>verbatim.</em>
              </h2>
            </div>
            <div className="feed-stats mono">
              <span>{view.stats.members} members</span>
              <span>{view.stats.signals} halves</span>
              <span className="is-mutual">{view.stats.matches} mutuals</span>
            </div>
          </div>
          <ol className="feed-list">
            <AnimatePresence initial={false}>
              {view.feed.slice(0, 14).map((f) => (
                <motion.li key={f.id} className="feed-item" layout initial={{ opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.45, ease: EASE_OUT }}>
                  <span className="mono feed-block">#{f.block.toLocaleString()}</span>
                  <span className={`feed-circuit is-${f.circuit}`}>{f.circuit}</span>
                  <span className="feed-bits mono">
                    {f.bits.length === 0
                      ? 'state update'
                      : f.bits.map((b, i) => (
                          <span key={i} className="feed-bit">
                            <span className="muted">{b.label}</span> {b.hex}
                          </span>
                        ))}
                  </span>
                  {f.mine && <span className="label feed-mine">yours · only you can tell</span>}
                </motion.li>
              ))}
            </AnimatePresence>
          </ol>
          <p className="label feed-note">
            {isLive
              ? 'Live: Cleave’s open room on Midnight Preview, read from the indexer every few seconds. Each move is a real zero-knowledge proof and a real transaction.'
              : 'Sandbox: the compiled Cleave contract running in this tab through compact-runtime. Same circuits, same asserts. No proofs, no chain, no wallet.'}
          </p>
        </section>
      </div>

      <SealSheet target={target} slotsLeft={view.slotsLeft} onClose={() => setTarget(null)} onSeal={onSeal} />
      <Reveal me={view.me} them={reveal} block={view.block} onClose={() => setReveal(null)} />
    </main>
  );
}
