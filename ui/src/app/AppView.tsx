import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEngine, type EngineMode } from './engine/useEngine';
import { LivePanel, download, short } from './LivePanel';
import { CIRCUIT_INFO, type DirectoryRow, type PairInfo, type SealStage } from './engine/types';
import { SealSheet } from './SealSheet';
import { Reveal } from './Reveal';
import { ProfileSheet } from './ProfileSheet';
import { PairView } from './PairView';
import { RowWho, SeatProfile } from './ProfileForm';
import { ChainSwitch, follow } from '../components/Nav';
import { Arrow, Mark, ThemeToggle } from '../components/Brand';
import { EASE_OUT } from '../lib/motion';
import { Avatar, HalfGlyph, OpenToChips, Roll } from './bits';
import { useMedia } from '../lib/media';
import { Onboard, forgetOnboardDraft } from './Onboard';
import { RestoreKey, SignOut } from './SeatKey';
import { NextStep } from './FirstSteps';
import { isHidden, profileOf } from './profileKit';
import { MESSAGES_SUB, MessagesPage, unreadTotal } from './Messages';
import { ROOM_NAME, ROOM_NUMBER } from '../../../src/room-public';
import './app.css';
import './shell.css';
import './chat.css';

// The app has its own shell, apart from the website: a sidebar with five places
// (Room, Matches, Messages, Ledger, Your seat) on desktop, a bottom tab bar on phones.
// Each place does one job.

const SPRING = { type: 'spring', stiffness: 520, damping: 40 } as const;
const ROOM = `Room ${ROOM_NUMBER} · ${ROOM_NAME}`;

function Slots({ left }: { left: number }) {
  return (
    <span className="slot-meter" role="img" aria-label={`${left} of 8 halves left`}>
      {Array.from({ length: 8 }, (_, i) => (
        <i key={i} className={i < 8 - left ? 'is-used' : ''} />
      ))}
    </span>
  );
}

type Page = 'room' | 'matches' | 'messages' | 'ledger' | 'seat';
/** Pages that open one pair with ?pair=. */
const hasPair = (p: Page) => p === 'matches' || p === 'messages';
const ICO = { width: 20, height: 20, viewBox: '0 0 20 20', fill: 'none', 'aria-hidden': true } as const;
const PAGES: { k: Page; label: string; title: string; sub: string; icon: React.ReactNode }[] = [
  {
    k: 'room',
    label: 'Room',
    title: 'Room',
    sub: 'Everyone here is a verified member. Open a profile, and seal a half for anyone you’d want. They only find out if they seal one for you.',
    icon: (
      <svg {...ICO}>
        <circle cx="7.5" cy="7" r="2.6" stroke="currentColor" strokeWidth="1.5" />
        <path d="M2.8 15.5c.6-2.4 2.4-3.8 4.7-3.8s4.1 1.4 4.7 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M13 4.8a2.4 2.4 0 0 1 0 4.5M14.6 11.9c1.3.5 2.2 1.7 2.6 3.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    k: 'matches',
    label: 'Matches',
    title: 'Matches',
    sub: 'Only you see this page. Who sealed for you is a count, never a name, until it’s mutual.',
    icon: (
      <svg {...ICO}>
        <path d="M9.2 3.2a6.8 6.8 0 0 0 0 13.6z" fill="currentColor" />
        <path d="M10.8 3.2a6.8 6.8 0 0 1 0 13.6z" stroke="currentColor" strokeWidth="1.5" />
      </svg>
    ),
  },
  {
    k: 'messages',
    label: 'Messages',
    title: 'Messages',
    sub: MESSAGES_SUB,
    icon: (
      <svg {...ICO}>
        <rect x="2.8" y="4.2" width="14.4" height="11.6" rx="2.6" stroke="currentColor" strokeWidth="1.5" />
        <path d="m3.7 6.3 5.4 4a1.5 1.5 0 0 0 1.8 0l5.4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    k: 'ledger',
    label: 'Ledger',
    title: 'Ledger',
    sub: 'Every move in the room, exactly as the chain recorded it. There are no names in it.',
    icon: (
      <svg {...ICO}>
        <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6.5 7.5h7M6.5 10h7M6.5 12.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    k: 'seat',
    label: 'Seat',
    title: 'Your seat',
    sub: 'Your key, how you’re connected, and which room you’re in.',
    icon: (
      <svg {...ICO}>
        <circle cx="7" cy="10" r="3.4" stroke="currentColor" strokeWidth="1.5" />
        <path d="M10.4 10h6.4M14.6 10v2.6M16.8 10v1.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
];

// Pages slide in the direction you moved, like a native tab view.
const PANEL = {
  enter: (d: number) => ({ x: d * 24, opacity: 0 }),
  center: { x: 0, opacity: 1, transition: { duration: 0.4, ease: EASE_OUT } },
  exit: (d: number) => ({ x: d * -16, opacity: 0, transition: { duration: 0.16, ease: [0.65, 0, 0.35, 1] as const } }),
};

function readPage(): Page {
  const p = new URLSearchParams(window.location.search).get('page');
  return p === 'matches' || p === 'messages' || p === 'ledger' || p === 'seat' ? p : 'room';
}

function readPair(): string | null {
  const q = new URLSearchParams(window.location.search);
  const h = q.get('pair');
  const p = q.get('page');
  return (p === 'matches' || p === 'messages') && h && /^[a-z0-9_.-]{2,24}$/.test(h) ? h : null;
}

/** What the Matches list says about a pair's notes. */
function noteState(p?: PairInfo): { t: string; hot: boolean } {
  if (!p) return { t: 'Open to read and send notes', hot: false };
  if (p.theirsIn && !p.mineSent) return { t: 'Their note is in. Send yours.', hot: true };
  if (p.theirsIn && p.mineSent) return { t: 'Notes swapped', hot: false };
  if (p.mineSent) return { t: 'Your note is sent', hot: false };
  return { t: 'No notes yet', hot: false };
}

export default function AppView() {
  const [mode, setModeState] = useState<EngineMode>(() => (new URLSearchParams(window.location.search).get('mode') === 'live' ? 'live' : 'sandbox'));
  const [page, setPageState] = useState<Page>(readPage);
  const [pair, setPairState] = useState<string | null>(readPair);
  const [dir, setDir] = useState(1);
  const writeUrl = (m: EngineMode, p: Page, h: string | null) => {
    const u = new URL(window.location.href);
    if (m === 'live') u.searchParams.set('mode', 'live');
    else u.searchParams.delete('mode');
    if (p === 'room') u.searchParams.delete('page');
    else u.searchParams.set('page', p);
    if (hasPair(p) && h) u.searchParams.set('pair', h);
    else u.searchParams.delete('pair');
    window.history.replaceState({}, '', u.pathname + u.search);
  };
  const setMode = (m: EngineMode) => {
    setModeState(m);
    setPairState(null);
    writeUrl(m, page, null);
  };
  const go = (p: Page, h: string | null = null) => {
    if (p === page && h === pair) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const from = PAGES.findIndex((x) => x.k === page) + (pair ? 0.5 : 0);
    const to = PAGES.findIndex((x) => x.k === p) + (h ? 0.5 : 0);
    setDir(to > from ? 1 : -1);
    setPageState(p);
    setPairState(hasPair(p) ? h : null);
    writeUrl(mode, p, hasPair(p) ? h : null);
    window.scrollTo({ top: 0 });
  };
  const openPair = (h: string) => go('matches', h);
  const openChat = (h: string) => go('messages', h);

  const { engine, view, error } = useEngine(mode);
  const [target, setTarget] = useState<DirectoryRow | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [editMe, setEditMe] = useState(false);
  const isLive = mode === 'live';
  const live = view.live;
  const joined = isLive ? !!live?.joined : !!view.joined;
  const [spectate, setSpectate] = useState(false);
  const [guide, setGuide] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const mobile = useMedia('(max-width: 760px)');

  // Joining from a long profile form leaves the window scrolled down. Start the room at the top.
  useEffect(() => {
    if (joined) window.scrollTo({ top: 0 });
  }, [joined]);

  // A match can land after the other side acts, not inside seal(): watch our mutuals and reveal each new one once.
  // Sandbox seats each keep their own list, so sitting in someone else's seat never replays their old matches,
  // and coming back to yours shows what changed while you were away.
  const seenBy = useRef(new Map<string, Set<string>>());
  const seen = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (!joined || !view.ready) {
      seenBy.current.clear();
      seen.current = null;
      return;
    }
    const s = seenBy.current.get(view.me);
    if (!s) {
      seenBy.current.set(view.me, new Set(view.matches));
      seen.current = seenBy.current.get(view.me)!;
      return;
    }
    seen.current = s;
    for (const m of view.matches) {
      if (!s.has(m)) {
        s.add(m);
        setReveal(m);
      }
    }
  }, [joined, view.ready, view.me, view.matches]);

  // Someone sealed for you: say so, briefly, without a name (there isn't one to say).
  // Switching seats in the Sandbox is not news, so it never raises the toast.
  const lastCount = useRef<{ me: string; n: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  useEffect(() => {
    if (!joined || !view.ready) {
      lastCount.current = null;
      return;
    }
    const prev = lastCount.current;
    lastCount.current = { me: view.me, n: view.sealedForMe };
    if (prev && prev.me === view.me && view.sealedForMe > prev.n) {
      setToast(view.sealedForMe === 1 ? 'Someone sealed a half for you.' : `${view.sealedForMe} people have sealed for you.`);
      window.clearTimeout(toastTimer.current);
      toastTimer.current = window.setTimeout(() => setToast(null), 4200);
    }
  }, [joined, view.ready, view.me, view.sealedForMe]);

  // Sandbox: the seat you took. When you sit in another member's seat, every page says so.
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    if (!joined) setHome(null);
    else if (!isLive) setHome((h) => h ?? view.me);
  }, [joined, isLive, view.me]);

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

  const sealFromProfile = (r: DirectoryRow) => {
    setProfileFor(null);
    window.setTimeout(() => setTarget(r), 180);
  };

  if (!joined && !(isLive && spectate)) {
    return (
      <Onboard
        mode={mode}
        setMode={setMode}
        engine={engine}
        view={view}
        error={error}
        onWatch={() => {
          setSpectate(true);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  // Test seats admitted from the command line stay out of the room's list.
  const people = view.directory.filter((d) => d.isYou || !isHidden(d.handle));
  const me = view.directory.find((d) => d.isYou);
  // Everyone you sealed for, including the ones it became mutual with.
  const sealedFor = people.filter((d) => d.youSealed || d.mutual);
  const mutuals = people.filter((d) => d.mutual);
  const pairs = view.pairs ?? [];
  const pairOf = (h: string) => pairs.find((p) => p.handle === h);
  const notesWaiting = pairs.filter((p) => p.theirsIn && !p.mineSent).length;
  const unread = unreadTotal(view);
  const cur = PAGES.find((p) => p.k === page)!;
  const takeSeat = () => setSpectate(false);
  const profileRow = profileFor ? (people.find((d) => d.handle === profileFor) ?? null) : null;

  // ---------- shared pieces ----------

  const status = (
    <span
      className={`shell-status mono${view.ready ? ' is-ready' : ''}${isLive ? ' is-live' : ''}`}
      title={isLive ? 'Midnight Preview, read from the public indexer' : 'The contract runs in this tab. Block numbers are simulated.'}
    >
      <span className={`pulse-dot${view.ready ? '' : ' is-idle'}`} />
      {isLive ? 'Live · Preview' : 'Sandbox'}
      {view.ready && !mobile && (
        <span className="dim">
          {isLive ? '' : 'sim '}#{view.block.toLocaleString()}
        </span>
      )}
    </span>
  );

  const modeSeg = (
    <div className="shell-seg" role="radiogroup" aria-label="Room">
      {(['sandbox', 'live'] as const).map((m) => (
        <button key={m} type="button" role="radio" aria-checked={mode === m} className={mode === m ? 'is-on' : ''} onClick={() => mode !== m && setMode(m)}>
          {mode === m && <motion.span layoutId="shell-seg" className="shell-seg-bg" transition={SPRING} />}
          <span>{m === 'sandbox' ? 'Sandbox' : 'Live'}</span>
        </button>
      ))}
    </div>
  );

  // Live: the room could not be read (indexer down, or an older room). Say so instead of loading forever.
  const readError = isLive && !view.ready && !error ? live?.error : undefined;
  const errorEl = error ? (
    <p className="app-error mono">
      Couldn’t start {isLive ? 'Live mode' : 'the contract runtime'}: {error}
    </p>
  ) : (
    readError && <p className="app-error mono">{readError}</p>
  );
  // Live actions that can't wait: connect, answer, record, and the transaction in flight. Shown on every page.
  const liveActions = isLive && joined && <LivePanel engine={engine} view={view} bar={false} onMutual={(h) => (seen.current?.add(h), setReveal(h))} />;
  const watchBanner = isLive && !joined && (
    <div className="watch-banner">
      <span>
        <span className="pulse-dot" /> You’re watching the live room. Take a seat to seal.
      </span>
      <button className="btn solid sm" onClick={takeSeat}>
        Take a seat <Arrow />
      </button>
    </div>
  );

  const awayBanner = !isLive && joined && home && view.me !== home && (
    <div className="watch-banner seat-away" role="status">
      <span>
        <Avatar handle={view.me} size={26} />
        {mobile ? (
          <span>
            In <b data-seal>@{view.me}</b>’s seat
          </span>
        ) : (
          <span>
            You’re in <b data-seal>@{view.me}</b>’s seat. This is what their device sees.
          </span>
        )}
      </span>
      <button className="btn sm" onClick={() => engine?.actAs(home)} disabled={!view.ready || view.busy}>
        Back to @{home}
      </button>
    </div>
  );

  // On a phone the toast rises from above the tab bar, so it never covers the page title.
  const toastEl = (
    <AnimatePresence>
      {toast && (
        <motion.div
          className="toast"
          role="status"
          initial={{ opacity: 0, y: mobile ? 16 : -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: mobile ? 10 : -10, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
          onClick={() => {
            setToast(null);
            go('matches', null);
          }}
        >
          <HalfGlyph state="half" />
          <span>
            <b>{toast}</b> Not who. Seal for the people you’d want.
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );

  // ---------- Room ----------

  const directory = (
    <section className="card dir" aria-label="Members">
      <div className="card-head dir-top">
        <h2 className="h3">Members</h2>
        <span className="label">{view.ready ? `${people.length} verified` : readError ? 'unavailable' : 'loading'}</span>
      </div>
      <div className="dir-head label">
        <span>Member</span>
        <span className="dir-ot-h">Open to</span>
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
            {readError ? (
              'Couldn’t read the room'
            ) : (
              <>
                <span className="spin" /> {isLive ? 'Reading the room from Midnight Preview…' : 'Deploying the contract in this tab…'}
              </>
            )}
          </p>
        </div>
      )}
      {people.map((r, i) => {
        const prof = profileOf(r.profile);
        return (
          <motion.div
            key={r.handle}
            className={`dir-row${r.isYou ? ' is-you' : ''}${r.mutual ? ' is-mutual' : ''}`}
            initial={{ opacity: 0, clipPath: 'inset(0 0 100% 0)' }}
            animate={{ opacity: 1, clipPath: 'inset(0 0 0% 0)' }}
            transition={{ delay: Math.min(i, 10) * 0.035, duration: 0.5, ease: EASE_OUT }}
            onClick={() => setProfileFor(r.handle)}
          >
            <button type="button" className="dir-open" aria-label={`Open @${r.handle}’s profile`} onClick={(e) => (e.stopPropagation(), setProfileFor(r.handle))}>
              <RowWho handle={r.handle} headline={prof.headline} you={r.isYou} mutual={r.mutual} />
            </button>
            <span className="dir-ot">
              <OpenToChips keys={prof.openTo} max={2} />
            </span>
            <span className="mono dir-key">{r.fp}</span>
            <span className="dir-act" onClick={(e) => e.stopPropagation()}>
              <AnimatePresence mode="popLayout" initial={false}>
                {r.isYou ? null : r.mutual ? (
                  <motion.button key="m" className="status-pill is-mutual" onClick={() => openPair(r.handle)} initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 520, damping: 24 }}>
                    <HalfGlyph state="mutual" /> Mutual
                  </motion.button>
                ) : r.youSealed ? (
                  <motion.button key="s" className="status-pill" title="You sealed a half. Only this device can see it." onClick={() => setProfileFor(r.handle)} initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.8, opacity: 0 }} transition={{ type: 'spring', stiffness: 520, damping: 30 }}>
                    <HalfGlyph state="half" /> Sealed
                  </motion.button>
                ) : !joined ? null : (
                  <motion.button key="b" className="btn sm dir-seal" onClick={() => setTarget(r)} disabled={view.busy || view.slotsLeft === 0} exit={{ scale: 0.8, opacity: 0 }}>
                    Seal <Arrow />
                  </motion.button>
                )}
              </AnimatePresence>
            </span>
          </motion.div>
        );
      })}
      <p className="dir-legend">
        <span>
          <HalfGlyph state="half" /> you sealed a half · only this device knows
        </span>
        <span>
          <HalfGlyph state="mutual" /> mutual
        </span>
        <span className="dir-legend-r">Profiles are public. Your seals are not.</span>
      </p>
    </section>
  );

  const roomPage = (
    <>
      {joined && guide && view.ready && <NextStep view={view} isLive={isLive} onDismiss={() => setGuide(false)} onOpenPair={openPair} />}
      {directory}
    </>
  );

  // ---------- Matches ----------

  const matchesPage = (
    <>
      <div className="stats3">
        <section className="card stat">
          <span className="label">Sealed for you</span>
          <Roll value={view.sealedForMe} className="stat-big" />
          <p className="stat-note">{view.sealedForMe === 0 ? 'Nobody yet, or nobody you’d know about.' : 'Never who. Unless you seal for them too.'}</p>
        </section>
        <section className="card stat">
          <span className="label">Halves left</span>
          <span className="stat-big mono">
            <Roll value={view.slotsLeft} />
            <span className="dim">/8</span>
          </span>
          <Slots left={view.slotsLeft} />
        </section>
        <section className={`card stat${view.matches.length ? ' is-mutual' : ''}`}>
          <span className="label">Mutuals</span>
          <Roll value={view.matches.length} className="stat-big" />
          <p className="stat-note">{view.matches.length ? 'Only the two of you can see each one.' : 'When it fits, it shows up here.'}</p>
        </section>
      </div>

      <div className="cols2">
        <section className="card plist">
          <div className="card-head">
            <h2 className="h3">Mutual</h2>
            <span className="label">{mutuals.length}</span>
          </div>
          {mutuals.length ? (
            <ul>
              {mutuals.map((r) => {
                const ns = noteState(pairOf(r.handle));
                return (
                  <li key={r.handle}>
                    <button type="button" className="plist-row is-mutual" onClick={() => openPair(r.handle)}>
                      <Avatar handle={r.handle} mutual size={36} />
                      <span className="plist-t">
                        <b data-seal>@{r.handle}</b>
                        <span className={ns.hot ? 'is-hot' : ''}>
                          {ns.hot && <i className="hot-dot" aria-hidden />}
                          {ns.t}
                        </span>
                      </span>
                      <span className="btn sm accent plist-go">
                        Open <Arrow />
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="plist-empty">No mutuals yet. When someone you sealed for seals for you, they appear here, and only here.</p>
          )}
        </section>
        <section className="card plist">
          <div className="card-head">
            <h2 className="h3">You sealed for</h2>
            <span className="label">only this device knows</span>
          </div>
          {sealedFor.length ? (
            <ul>
              {sealedFor.map((r) => {
                const hasNote = !r.mutual && (!!engine?.draftNote(r.handle) || !!engine?.draftFile(r.handle));
                return (
                  <li key={r.handle}>
                    <button type="button" className={`plist-row${r.mutual ? ' is-mutual' : ''}`} onClick={() => (r.mutual ? openPair(r.handle) : setProfileFor(r.handle))}>
                      <Avatar handle={r.handle} mutual={r.mutual} size={36} />
                      <span className="plist-t">
                        <b data-seal>@{r.handle}</b>
                        <span>{hasNote ? 'Note ready' : profileOf(r.profile).headline || 'No headline yet'}</span>
                      </span>
                      {r.mutual ? (
                        <span className="status-pill is-mutual">
                          <HalfGlyph state="mutual" /> Mutual
                        </span>
                      ) : (
                        <span className="status-pill">
                          <HalfGlyph state="half" /> Waiting
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="plist-empty">
              <p>You haven’t sealed for anyone yet.</p>
              <button className="btn sm" onClick={() => go('room')}>
                Go to the room <Arrow />
              </button>
            </div>
          )}
        </section>
      </div>
    </>
  );

  // ---------- Ledger ----------

  const ledgerPage = (
    <section className="feed card">
      <div className="feed-head">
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
        <span>{isLive ? 'Block' : 'Block · sim'}</span>
        <span>Circuit</span>
        <span>Public values</span>
      </div>
      <ol className="feed-list">
        <AnimatePresence initial={false}>
          {view.feed.slice(0, 30).map((f) => (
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
              <span className={`feed-circuit is-${f.circuit}`} title={CIRCUIT_INFO[f.circuit]}>
                {f.circuit}
              </span>
              <span className="feed-bits mono">
                {f.bits.length === 0
                  ? 'state update'
                  : f.bits.map((b, i) => (
                      <span key={i} className="feed-bit">
                        <span className="dim">{b.label}</span> {b.hex}
                      </span>
                    ))}
              </span>
              {f.mine && (
                <span className="feed-mine" title="Only you can tell this one is yours">
                  {mobile ? 'yours' : 'yours · only you can tell'}
                </span>
              )}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
      <p className="feed-note">
        {isLive
          ? 'Cleave’s open room on Midnight Preview, read from the public indexer every few seconds. Each move is a real zero-knowledge proof and a real transaction.'
          : 'The compiled Cleave contract running in this tab through compact-runtime. Same circuits, same checks. No proofs, no chain, no wallet, and the block numbers are simulated.'}
      </p>
    </section>
  );

  // ---------- Your seat ----------

  const seatPage = (
    <div className="cols2">
      {joined && <SeatProfile engine={engine} view={view} fp={me?.fp} openEdit={editMe} onEditOpened={() => setEditMe(false)} />}
      <section className="card seat-id">
        <div className="card-head">
          <span className="label">{joined ? 'Your key' : 'You'}</span>
          {joined && <span className="label dim">private</span>}
        </div>
        {joined ? (
          <div className="seat-key">
            <span className="seat-key-ico" aria-hidden>
              <svg viewBox="0 0 20 20" width="20" height="20" fill="none">
                <circle cx="7" cy="10" r="3.4" stroke="currentColor" strokeWidth="1.5" />
                <path d="M10.4 10h6.4M14.6 10v2.6M16.8 10v1.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
            </span>
            <div className="seat-key-t">
              <p className="seat-key-fp mono">{me ? me.fp : '····'}</p>
              <p className="seat-role">
                Public key of <span data-seal>@{view.me}</span>. The secret half never leaves this device.
              </p>
            </div>
          </div>
        ) : (
          <div className="plist-empty">
            <p>You’re watching. Take a seat to seal for people and get your own counts.</p>
            <button className="btn solid sm" onClick={takeSeat}>
              Take a seat <Arrow />
            </button>
          </div>
        )}
        <p className="seat-note">
          Your seat is a key made on this device. Cleave never sees it, and there is no account or password.
          {isLive
            ? joined
              ? ' Back it up: the backup is the only way back into your seat, here or on another computer. Signing out removes the key from this browser.'
              : ' Already have a seat? Restore it from your key backup.'
            : ''}
        </p>
        <div className="seat-actions">
          {isLive && joined && engine?.exportIdentity && (
            <button className="btn sm" onClick={() => download(`cleave-key-${live?.handle ?? 'member'}.json`, engine.exportIdentity!())}>
              Back up my key
            </button>
          )}
          {isLive && joined && (
            <SignOut
              engine={engine}
              handle={live?.handle}
              onSignedOut={() => {
                forgetOnboardDraft();
                setSpectate(false);
                go('room');
              }}
            />
          )}
          {isLive && !joined && <RestoreKey engine={engine} />}
          {!isLive && joined && (
            <button
              className="btn sm"
              onClick={() => {
                // A fresh room starts at the room, not on this page.
                go('room');
                void engine?.reset();
              }}
              disabled={!view.ready || view.busy}
            >
              Start over
            </button>
          )}
        </div>
      </section>

      <section className="card seat-conn">
        <div className="card-head">
          <span className="label">Room</span>
          {status}
        </div>
        <dl className="seat-dl">
          <div>
            <dt>Room</dt>
            <dd>{ROOM}</dd>
          </div>
          <div>
            <dt>Runs on</dt>
            <dd>{isLive ? 'Midnight Preview' : 'This tab (Sandbox)'}</dd>
          </div>
          {isLive && (
            <>
              <div>
                <dt>Contract</dt>
                <dd className="mono">{short(live?.room)}</dd>
              </div>
              <div>
                <dt>Wallet</dt>
                <dd className="mono">{live?.wallet === 'connected' ? `Lace · ${short(live.address)}` : 'Not connected'}</dd>
              </div>
              <div>
                <dt>Last read</dt>
                <dd className="mono">{live?.lastRead ? new Date(live.lastRead).toLocaleTimeString() : '·'}</dd>
              </div>
            </>
          )}
        </dl>
        {isLive && live && live.wallet !== 'no-wallet' && (
          <div className="seat-actions">
            {live.wallet === 'connected' ? (
              <button className="btn sm" onClick={() => engine?.disconnect?.()} disabled={live.txInFlight}>
                Disconnect Lace
              </button>
            ) : (
              <button className="btn sm" onClick={() => engine?.connect?.()} disabled={live.wallet === 'connecting'}>
                {live.wallet === 'connecting' ? (
                  <>
                    <span className="spin" /> Waiting for Lace…
                  </>
                ) : (
                  <>
                    Connect Lace <Arrow />
                  </>
                )}
              </button>
            )}
          </div>
        )}
        <div className="seat-mode">
          <p>
            {isLive
              ? 'Live uses real proofs and real transactions. Sandbox runs the same contract in this tab with simulated members.'
              : 'Sandbox runs the real contract in this tab. Live puts you in the open room on Midnight Preview with Lace.'}
            {mobile ? '' : ' Switch between them at the top right.'}
          </p>
          {mobile && (
            <div className="seat-switches">
              {modeSeg}
              <ChainSwitch />
            </div>
          )}
        </div>
      </section>

      {!isLive && joined && (
        <section className="card app-seats seat-span">
          <div className="card-head">
            <span className="label">See the room as someone else</span>
            <span className="label dim">sandbox only</span>
          </div>
          <p className="seats-note">Every member’s device lives in this tab, so you can sit in their seat and see exactly what they see. On Preview you only ever hold your own key.</p>
          <LayoutGroup id="seats">
            <div className="seats">
              {[...view.seats].sort((a, b) => Number(b.handle === home) - Number(a.handle === home)).map((s) => (
                <button key={s.handle} className={`seat-chip${s.handle === view.me ? ' is-on' : ''}`} onClick={() => engine?.actAs(s.handle)} disabled={!view.ready || view.busy}>
                  {s.handle === view.me && <motion.span layoutId="seat-on" className="seat-chip-bg" transition={SPRING} />}
                  <span>@{s.handle}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>
        </section>
      )}
    </div>
  );

  const showPair = page === 'matches' && !!pair;
  const isMessages = page === 'messages';
  // A phone shows one conversation full height, without the tab bar, so the composer always has the bottom of the screen.
  const chatOpen = isMessages && !!pair && !!view.chats?.some((c) => c.handle === pair);
  const phoneThread = mobile && chatOpen;
  const body = page === 'room' ? roomPage : page === 'matches' ? matchesPage : page === 'ledger' ? ledgerPage : seatPage;

  const pageEl = (
    <AnimatePresence mode="popLayout" initial={false} custom={dir}>
      <motion.div
        key={showPair ? `pair:${pair}` : isMessages && mobile ? `messages:${pair ?? ''}` : page}
        className={`page-in${isMessages && (!mobile || phoneThread) ? ' is-fill' : ''}`}
        custom={dir}
        variants={PANEL}
        initial="enter"
        animate="center"
        exit="exit"
      >
        {showPair ? (
          <PairView key={`${view.me}:${pair}`} them={pair!} view={view} engine={engine} room={ROOM} onBack={() => go('matches', null)} onConversation={() => openChat(pair!)} />
        ) : isMessages ? (
          <MessagesPage
            view={view}
            engine={engine}
            pair={pair}
            joined={joined}
            room={ROOM}
            onOpen={openChat}
            onBack={() => go('messages', null)}
            onOpenPair={openPair}
            onRoom={() => go('room')}
          />
        ) : (
          <>
            <header className="page-head">
              <h1 className="page-title">{cur.title}</h1>
              <p className="page-sub">{cur.sub}</p>
            </header>
            {body}
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );

  const badge = (k: Page) =>
    k === 'room'
      ? view.ready
        ? view.directory.length
        : null
      : k === 'matches'
        ? view.matches.length
          ? view.matches.length
          : view.sealedForMe || null
        : k === 'messages'
          ? unread || null
          : null;

  const sheets = (
    <>
      <ProfileSheet
        row={profileRow}
        engine={engine}
        joined={joined}
        slotsLeft={view.slotsLeft}
        busy={view.busy}
        onClose={() => setProfileFor(null)}
        onSeal={sealFromProfile}
        onOpenPair={(h) => {
          setProfileFor(null);
          openPair(h);
        }}
        onEditMe={() => {
          setProfileFor(null);
          setEditMe(true);
          go('seat');
        }}
      />
      <SealSheet target={target} engine={engine} slotsLeft={view.slotsLeft} onClose={() => setTarget(null)} onSeal={onSeal} live={isLive ? { stage: live?.txStage, since: live?.txSince } : undefined} />
      <Reveal
        me={view.me}
        them={reveal}
        block={view.block}
        simulated={!isLive}
        onClose={() => setReveal(null)}
        onOpen={(h) => {
          setReveal(null);
          openPair(h);
        }}
      />
    </>
  );

  // ---------- phone ----------

  if (mobile) {
    return (
      <div className={`app shell is-mobile${phoneThread ? ' is-thread' : ''}`}>
        {/* A phone thread gives the whole screen to the conversation; its header has the relay status and the way back. */}
        {!phoneThread && (
          <header className="m-bar">
            <a
              className="m-brand"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                follow('/');
              }}
              aria-label="Cleave website"
            >
              <Mark size={22} />
            </a>
            <span className="m-room">
              Room {ROOM_NUMBER} <span className="dim">· {ROOM_NAME}</span>
            </span>
            {status}
          </header>
        )}
        <main className={`page${phoneThread ? ' is-thread' : ''}`}>
          {errorEl}
          {watchBanner}
          {awayBanner}
          {liveActions}
          {pageEl}
        </main>
        {toastEl}
        <nav className="tabbar" aria-label="App" hidden={phoneThread}>
          {PAGES.map((t) => (
            <button
              key={t.k}
              className={`tab${page === t.k ? ' is-on' : ''}`}
              onClick={() => go(t.k, null)}
              aria-current={page === t.k ? 'page' : undefined}
              aria-label={
                t.k === 'messages' && unread > 0
                  ? `Messages, ${unread} unread`
                  : t.k === 'matches' && notesWaiting > 0
                    ? `Matches, a note is waiting`
                    : undefined
              }
            >
              {page === t.k && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
              <span className="tab-ico">{t.icon}</span>
              <span className="tab-t">{t.label}</span>
              {t.k === 'matches' && (notesWaiting > 0 || view.matches.length > 0) && <span className={`tab-dot${notesWaiting ? ' is-hot' : ''}`} aria-hidden />}
              {t.k === 'messages' && unread > 0 && <span className="tab-dot is-hot" aria-hidden />}
            </button>
          ))}
        </nav>
        {sheets}
      </div>
    );
  }

  // ---------- desktop ----------

  return (
    <div className="app shell">
      <aside className="side">
        <a
          className="side-brand"
          href="/"
          onClick={(e) => {
            e.preventDefault();
            follow('/');
          }}
        >
          <Mark size={22} />
          <span>Cleave</span>
        </a>

        <div className="side-room">
          <span className="side-room-t">
            <span className="label">Room {ROOM_NUMBER}</span>
            <span className="side-room-n">{ROOM_NAME}</span>
          </span>
          {status}
        </div>

        <nav className="side-nav" aria-label="App">
          <LayoutGroup id="side">
            {PAGES.map((t) => {
              const n = badge(t.k);
              return (
                <button key={t.k} className={`side-item${page === t.k ? ' is-on' : ''}`} onClick={() => go(t.k, null)} aria-current={page === t.k ? 'page' : undefined}>
                  {page === t.k && <motion.span layoutId="side-pill" className="side-pill" transition={SPRING} />}
                  <span className="side-ico">{t.icon}</span>
                  <span>{t.title}</span>
                  {t.k === 'matches' && notesWaiting > 0 && <i className="hot-dot side-hot" title="A note is waiting for you" />}
                  {/* Accent only for something new (unread messages). The Matches count is a total, so it stays neutral. */}
                  {n !== null && (
                    <span className={`side-n mono${t.k === 'messages' ? ' is-mutual' : ''}`} aria-label={t.k === 'messages' ? `${n} unread` : undefined}>
                      {n}
                    </span>
                  )}
                </button>
              );
            })}
          </LayoutGroup>
        </nav>

        <div className="side-foot">
          {joined ? (
            <button className="side-me" onClick={() => go('seat')}>
              <Avatar handle={view.me} size={34} />
              <span className="side-me-t">
                <b data-seal>@{view.me}</b>
                <span className="mono">key {me ? me.fp : '····'}</span>
              </span>
            </button>
          ) : (
            <button className="btn solid sm side-take" onClick={takeSeat}>
              Take a seat <Arrow />
            </button>
          )}
          <div className="side-foot-row">
            <ThemeToggle withLabel />
            <a
              className="side-site"
              href="/"
              onClick={(e) => {
                e.preventDefault();
                follow('/');
              }}
            >
              Website
              <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden>
                <path d="M4 2.5h5.5V8M9.5 2.5 3 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
          </div>
        </div>
      </aside>

      <div className="shell-main">
        <header className="topbar">
          <p className="crumbs">
            <span className="dim">{ROOM}</span>
            <span className="dim crumbs-sep">/</span>
            {/* The crumb names the conversation on screen, never a handle from the URL that isn't one. */}
            {showPair || chatOpen ? (
              <>
                <button className="crumbs-link" onClick={() => go(page, null)}>
                  {cur.title}
                </button>
                <span className="dim crumbs-sep">/</span>
                <span data-seal>@{pair}</span>
              </>
            ) : (
              <span>{cur.title}</span>
            )}
          </p>
          <div className="topbar-r">
            <ChainSwitch />
            {modeSeg}
          </div>
        </header>
        <main className={`page${isMessages ? ' is-fill' : ''}`}>
          {errorEl}
          {watchBanner}
          {awayBanner}
          {liveActions}
          {pageEl}
        </main>
      </div>
      {toastEl}
      {sheets}
    </div>
  );
}
