import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { useEngine, type EngineMode } from './engine/useEngine';
import { LivePanel, download, short } from './LivePanel';
import { CIRCUIT_INFO, type DirectoryRow, type PairInfo, type SealStage } from './engine/types';
import { SealSheet } from './SealSheet';
import { Reveal } from './Reveal';
import { ProfileSheet } from './ProfileSheet';
import { PairView } from './PairView';
import { SeatProfile } from './ProfileForm';
import { ChainSwitch, follow } from '../components/Nav';
import { Arrow, Mark, ThemeToggle } from '../components/Brand';
import { EASE_OUT } from '../lib/motion';
import { useLaunchReady } from '../lib/splash';
import { ChainLegend, useChainView } from '../lib/chain';
import { Avatar, HalfGlyph, Roll } from './bits';
import { touchFirst, useMedia } from '../lib/media';
import { Onboard, forgetOnboardDraft } from './Onboard';
import { RestoreKey, SignOut } from './SeatKey';
import { NextStep } from './FirstSteps';
import { fold, isHidden, profileOf, readProfileLink } from './profileKit';
import { MESSAGES_SUB, MessagesPage, unreadTotal } from './Messages';
import { RoomInfo } from './RoomInfo';
import { ShareCard, ShareSheet } from './ShareProfile';
import { n, NO_FILTER, type DirFilter } from './DirSearch';
import { Directory } from './Directory';
import { CheatPage } from './Cheat';
import { ROOM_NAME, ROOM_NUMBER } from '../../../src/room-public';
import './app.css';
import './shell.css';
import './chat.css';
import './room.css';

// The app has its own shell, apart from the website: a sidebar with six places
// (Room, Matches, Messages, Ledger, Try to cheat, Your seat) on desktop, a bottom tab bar on phones.
// Each place does one job. Phones keep five tabs: Try to cheat opens from the Ledger page and belongs to its tab.

const SPRING = { type: 'spring', stiffness: 520, damping: 40 } as const;
/** After a "sealed for you" toast, how long before another can appear (ms): a burst of seals is one toast. */
const TOAST_QUIET = 20_000;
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

type Page = 'room' | 'matches' | 'messages' | 'ledger' | 'cheat' | 'seat';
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
    sub: 'Every move in the room, as the chain records it. Handles and profiles are public on purpose. Seals, matches and notes are values no one can link to a member.',
    icon: (
      <svg {...ICO}>
        <rect x="3.2" y="3.2" width="13.6" height="13.6" rx="3" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6.5 7.5h7M6.5 10h7M6.5 12.5h4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    ),
  },
  {
    k: 'cheat',
    label: 'Cheat',
    title: 'Try to cheat',
    sub: 'Play the dishonest client. Each attack runs against the compiled contract in a throwaway room, and you read exactly what the contract says back.',
    icon: (
      <svg {...ICO}>
        <path d="M10 2.9 4.2 5v4.4c0 3.5 2.4 6.2 5.8 7.5 3.4-1.3 5.8-4 5.8-7.5V5z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        <path d="m8 8.2 4 4M12 8.2l-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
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
  return p === 'matches' || p === 'messages' || p === 'ledger' || p === 'cheat' || p === 'seat' ? p : 'room';
}

function readPair(): string | null {
  const q = new URLSearchParams(window.location.search);
  const h = q.get('pair');
  const p = q.get('page');
  return (p === 'matches' || p === 'messages') && h && /^[a-z0-9_.-]{2,24}$/.test(h) ? h : null;
}

// A profile link (/u/<handle>) opens that member's profile. A visitor without a seat who presses
// "Join the room to seal for @x" is remembered for this tab, so a reload in the middle of joining
// (after installing Lace, say) goes back to joining, not back to the profile.
const JOIN_FOR = 'cleave-join-for';
function readJoinFor(): string | null {
  try {
    return sessionStorage.getItem(JOIN_FOR);
  } catch {
    return null;
  }
}
function writeJoinFor(h: string | null) {
  try {
    if (h) sessionStorage.setItem(JOIN_FOR, h);
    else sessionStorage.removeItem(JOIN_FOR);
  } catch {
    /* storage blocked: a reload just shows the profile again */
  }
}

/** What the app opens with, from the URL. */
function readBoot() {
  const q = new URLSearchParams(window.location.search);
  const link = readProfileLink();
  const want = link && 'handle' in link ? link.handle : null;
  const m = q.get('mode');
  // A profile link opens the live room, the one people share, unless it asks for the Sandbox.
  const mode: EngineMode = link ? (m === 'sandbox' ? 'sandbox' : 'live') : m === 'live' ? 'live' : 'sandbox';
  return {
    mode,
    want,
    note: link && 'bad' in link ? ({ bad: true } as LinkNote) : null,
    // Someone without a seat lands in the live room as a watcher, so the profile opens straight away. A watcher's own
    // URL says so too (watch=1), so a reload, or Back from the docs, returns to the room and not to the front door.
    spectate: mode === 'live' && ((!!link && (!want || readJoinFor() !== want)) || (q.get('watch') === '1' && !readJoinFor())),
    query: (q.get('q') ?? '').slice(0, 80),
  };
}

/** Why a profile link didn't open a profile, or (here) that the member it named has since joined. */
type LinkNote = { handle: string; here?: boolean } | { bad: true };

/**
 * The URL says what is on screen: /app?mode=…&watch=1&page=…&pair=…&u=…&q=… (watch: watching the live room without
 * a seat, u: an open profile, q: a room search). A /u/<handle> link becomes /app?mode=live&u=<handle>, and closing the
 * profile drops u, so a reload shows what you see.
 */
function urlFor(s: { mode: EngineMode; watch: boolean; page: Page; pair: string | null; u: string | null; q: string }): string {
  const u = new URL(window.location.href);
  if (u.pathname.startsWith('/u/')) u.pathname = '/app';
  // A profile in the URL opens the live room unless told otherwise, so the Sandbox says so.
  if (s.mode === 'live') u.searchParams.set('mode', 'live');
  else if (s.u) u.searchParams.set('mode', 'sandbox');
  else u.searchParams.delete('mode');
  if (s.watch) u.searchParams.set('watch', '1');
  else u.searchParams.delete('watch');
  if (s.page === 'room') u.searchParams.delete('page');
  else u.searchParams.set('page', s.page);
  if (hasPair(s.page) && s.pair) u.searchParams.set('pair', s.pair);
  else u.searchParams.delete('pair');
  if (s.u) u.searchParams.set('u', s.u);
  else u.searchParams.delete('u');
  if (s.page === 'room' && s.q.trim()) u.searchParams.set('q', s.q.trim());
  else u.searchParams.delete('q');
  return u.pathname + u.search;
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
  const [boot] = useState(readBoot);
  const [mode, setModeState] = useState<EngineMode>(boot.mode);
  const [page, setPageState] = useState<Page>(readPage);
  const [pair, setPairState] = useState<string | null>(readPair);
  const [dir, setDir] = useState(1);
  // A profile someone asked for (a link, or "Join the room to seal for @x") that isn't on screen yet.
  const [want, setWant] = useState<string | null>(boot.want);
  const [linkNote, setLinkNote] = useState<LinkNote | null>(boot.note);
  // The member search lives in <Directory>, so typing re-renders the list and nothing else. It reports here once it
  // settles: for ?q= in the URL, and to start from when you come back to the Room page.
  const [filter, setFilter] = useState<DirFilter>(() => ({ ...NO_FILTER, query: boot.query }));
  const setMode = (m: EngineMode) => {
    setModeState(m);
    setPairState(null);
    // A profile the other room didn't have is looked for again in this one.
    if (linkNote && 'handle' in linkNote) setWant(linkNote.handle);
    setLinkNote(null);
  };
  const watchingRef = useRef(false);
  /**
   * Moves to a page (and a pair on Matches or Messages). Each move is a history entry, so Back and Forward walk
   * through the app's pages; `replace` is for moves the app makes by itself (opening the newest conversation, a pair
   * that stopped being valid), which must not leave a step to go back to.
   */
  const go = (p: Page, h: string | null = null, { replace = false }: { replace?: boolean } = {}) => {
    if (p === page && h === pair) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const from = PAGES.findIndex((x) => x.k === page) + (pair ? 0.5 : 0);
    const to = PAGES.findIndex((x) => x.k === p) + (h ? 0.5 : 0);
    setDir(to > from ? 1 : -1);
    setPageState(p);
    setPairState(hasPair(p) ? h : null);
    // A new page leaves any open profile behind; the URL effect below adds u= back if one stays open.
    const next = urlFor({ mode, watch: watchingRef.current, page: p, pair: hasPair(p) ? h : null, u: null, q: filter.query });
    if (next !== window.location.pathname + window.location.search) {
      if (replace) window.history.replaceState({ cleave: 1 }, '', next);
      // A conversation opened from the Messages list remembers it, so its ← can step back to the list (see backToList).
      else window.history.pushState({ cleave: 1, fromList: page === 'messages' && !pair && p === 'messages' && !!h }, '', next);
    }
    window.scrollTo({ top: 0 });
  };
  const openPair = (h: string) => go('matches', h);
  const openChat = (h: string) => go('messages', h);
  /** A phone thread's ←: the list it came from is the entry before, so step back to it; otherwise swap this one for it. */
  const backToList = () => {
    if ((window.history.state as { fromList?: boolean } | null)?.fromList) window.history.back();
    else go('messages', null, { replace: true });
  };

  const { engine, view, error, retry } = useEngine(mode);
  const [target, setTarget] = useState<DirectoryRow | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const [profileFor, setProfileFor] = useState<string | null>(null);
  const [editMe, setEditMe] = useState(false);
  const isLive = mode === 'live';
  const live = view.live;
  const joined = isLive ? !!live?.joined : !!view.joined;
  const [spectate, setSpectate] = useState(boot.spectate);
  // The "Your first match" guide. It retires itself once you've sent your note to your first match (the journey
  // is done), and a dismissal sticks: on Live per seat in local storage, in the Sandbox for this tab.
  const [guideGone, setGuideGone] = useState<string | null>(null);
  const guideKey = view.me ? `cleave-guide-done:v1:${isLive ? 'live' : 'sandbox'}:${view.me}` : '';
  const guideDismissed = (() => {
    if (!guideKey) return false;
    if (guideGone === guideKey) return true;
    if (!isLive) return false;
    try {
      return localStorage.getItem(guideKey) === '1';
    } catch {
      return false;
    }
  })();
  // The guide's "first match" is the first one this seat got, not whichever the list happens to put first: engines list
  // matches in room order, so a later match can sort ahead of it. Remembered per seat while it stays a match.
  const firstBy = useRef(new Map<string, string>());
  const seatKey = `${mode}:${view.me}`;
  let firstMatch = firstBy.current.get(seatKey);
  if (!firstMatch || !view.matches.includes(firstMatch)) {
    firstMatch = view.matches[0];
    if (firstMatch) firstBy.current.set(seatKey, firstMatch);
    else firstBy.current.delete(seatKey);
  }
  const firstPair = firstMatch ? view.pairs.find((pr) => pr.handle === firstMatch) : undefined;
  const guide = !guideDismissed && !firstPair?.mineSent;
  const hideGuide = () => {
    if (!guideKey) return;
    if (isLive) {
      try {
        localStorage.setItem(guideKey, '1');
      } catch {
        /* storage blocked: it stays hidden for this visit */
      }
    }
    setGuideGone(guideKey);
  };
  const [toast, setToast] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  // "Keep my seat" puts focus back on the "Start over" button it came from, not on <body>.
  const refocusReset = useRef(false);
  const [shareOpen, setShareOpen] = useState(false);
  const mobile = useMedia('(max-width: 760px)');
  const shellShown = joined || (isLive && spectate);
  // The launch splash holds until the room is up: the Sandbox seeded (in short chunks, so the page stays responsive), or
  // Live's first ledger read; or until either has failed. It gives up by itself after 4 s.
  useLaunchReady(view.ready || !!error || !!live?.error);

  // Test seats admitted from the command line stay out of the room's list.
  const people = useMemo(() => view.directory.filter((d) => d.isYou || !isHidden(d.handle)), [view.directory]);
  // The chain's count is the headline; the list can be shorter by the test seats it leaves out.
  const memberCount = Math.max(view.stats.members, people.length);
  const hiddenSeats = memberCount - people.length;

  // The URL follows the screen. Page moves push history entries in go(); everything else here (an open profile, the
  // search once it settles) replaces the current entry, so Back is never a profile closing or a letter typed.
  const watching = isLive && spectate && !joined;
  watchingRef.current = watching;
  // Starting or stopping watching the live room is a new screen (the room, or the front door), so it is one history
  // step: Back returns to the screen before. The move sets this just before it happens; the effect below spends it.
  const pushUrl = useRef(false);
  useEffect(() => {
    const next = urlFor({ mode, watch: watching, page, pair, u: profileFor ?? want, q: filter.query });
    if (next !== window.location.pathname + window.location.search) {
      if (pushUrl.current) window.history.pushState({ cleave: 1 }, '', next);
      else window.history.replaceState(window.history.state, '', next);
    }
    pushUrl.current = false;
  }, [mode, watching, page, pair, profileFor, want, filter.query]);

  // Back and Forward: the page and pair come from the URL again, and so does an open profile.
  useEffect(() => {
    const onPop = () => {
      const p = readPage();
      const h = readPair();
      setPageState((cur) => {
        const from = PAGES.findIndex((x) => x.k === cur);
        const to = PAGES.findIndex((x) => x.k === p);
        setDir(to >= from ? 1 : -1);
        return p;
      });
      setPairState(h);
      // Watching the live room, or at its front door: as that entry was. (A member's own URL never says watch=1.)
      setSpectate(new URLSearchParams(window.location.search).get('watch') === '1');
      const u = new URLSearchParams(window.location.search).get('u');
      if (u && /^[a-z0-9_.-]{2,24}$/.test(u)) setWant(u);
      else setProfileFor(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // A profile that was asked for opens once the room is read and on screen: at once for a member or a watcher,
  // after joining for someone who pressed "Join the room to seal". A handle the room doesn't have gets a calm note.
  useEffect(() => {
    if (!want || !view.ready || !shellShown) return;
    if (view.directory.some((d) => d.handle === want && (d.isYou || !isHidden(d.handle)))) {
      setProfileFor(want);
      setLinkNote(null);
    } else setLinkNote({ handle: want });
    setWant(null);
    writeJoinFor(null);
  }, [want, view.ready, view.directory, shellShown]);

  // A handle the room didn't have yet is looked for again as the room changes: the note never goes stale. If it was
  // you who joined with it, the note just goes; if someone else did, it says they're here, with their profile a tap away.
  useEffect(() => {
    if (!linkNote || !('handle' in linkNote) || linkNote.here) return;
    const d = view.directory.find((x) => x.handle === linkNote.handle && (x.isYou || !isHidden(x.handle)));
    if (d) setLinkNote(d.isYou ? null : { handle: d.handle, here: true });
  }, [linkNote, view.directory]);

  /** A visitor without a seat wants to seal for `h`: join first, then come back to their profile. */
  const joinFor = (h: string) => {
    if (watching) pushUrl.current = true;
    setProfileFor(null);
    setWant(h);
    writeJoinFor(h);
    setSpectate(false);
    window.scrollTo({ top: 0 });
  };

  /** The Sandbox didn't have a linked handle: look in the live room, as a watcher, so the profile can open there. */
  const lookInLive = () => {
    setSpectate(true);
    setMode('live');
  };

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
  // Switching seats in the Sandbox is not news, so it never raises the toast. Seals can arrive in a burst (the Sandbox's
  // cast notices a newcomer within a minute), so one toast speaks for a burst: while it is up, a new seal updates its
  // count in place, and after it goes, nothing new pops up for TOAST_QUIET. It never appears over an open sheet or the
  // reveal, or while you're typing. The count itself is always on the Matches page.
  const lastCount = useRef<{ me: string; n: number } | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const toastAt = useRef(-Infinity);
  const toastUp = useRef(false);
  toastUp.current = toast !== null;
  useEffect(() => () => window.clearTimeout(toastTimer.current), []);
  useEffect(() => {
    if (!joined || !view.ready) {
      lastCount.current = null;
      return;
    }
    const prev = lastCount.current;
    lastCount.current = { me: view.me, n: view.sealedForMe };
    if (!prev || prev.me !== view.me || view.sealedForMe <= prev.n) return;
    const msg = view.sealedForMe === 1 ? 'Someone sealed a half for you.' : `${view.sealedForMe} people have sealed for you.`;
    if (toastUp.current) {
      setToast(msg);
      return;
    }
    const a = document.activeElement;
    const typing = a instanceof HTMLElement && (a.isContentEditable || a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !/^(button|checkbox|radio|range|file|submit|reset)$/.test((a as HTMLInputElement).type)));
    if (typing || document.querySelector('.sheet-backdrop, .reveal') || Date.now() - toastAt.current < TOAST_QUIET) return;
    toastAt.current = Date.now();
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  }, [joined, view.ready, view.me, view.sealedForMe]);

  // Sandbox: the seat you took. When you sit in another member's seat, every page says so.
  const [home, setHome] = useState<string | null>(null);
  useEffect(() => {
    if (!joined) setHome(null);
    else if (!isLive) setHome((h) => h ?? view.me);
  }, [joined, isLive, view.me]);

  // Switching seats (Sandbox): a pair page open for the old seat may mean nothing in the new one (or be the new seat
  // itself). It goes back to the list, in place, so "Back to @you" lands on a page that exists.
  const lastMe = useRef(view.me);
  useEffect(() => {
    if (lastMe.current === view.me) return;
    lastMe.current = view.me;
    if (pair && (pair === view.me || !view.matches.includes(pair))) go(page, null, { replace: true });
    // Only when the seat changes.
  }, [view.me]);

  // The Sandbox lives in this tab: a reload starts a fresh room. Once there is something to lose (a match, a
  // conversation), the browser asks before leaving.
  const sandboxStake = !isLive && joined && (view.matches.length > 0 || !!view.chats?.some((c) => !!c.last));
  useEffect(() => {
    if (!sandboxStake) return;
    const ask = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [sandboxStake]);

  // The tab's title names the page, with unread messages first, as mail does: "(2) Messages · Cleave".
  const unreadNow = unreadTotal(view);
  const titlePage = shellShown ? (PAGES.find((x) => x.k === page)?.title ?? 'Room') : 'Get your seat';
  useEffect(() => {
    const before = document.title;
    return () => {
      document.title = before;
    };
  }, []);
  useEffect(() => {
    document.title = `${unreadNow > 0 ? `(${unreadNow}) ` : ''}${titlePage} · Cleave`;
  }, [unreadNow, titlePage]);

  // "Start over?" is asked on the Seat page: leaving the page drops the question.
  useEffect(() => setConfirmReset(false), [page, joined]);

  // Chain view belongs to the room's screens: leaving them (Start over, signing out) turns it off, so the front door
  // never shows hatched bars with no legend and no switch.
  const chainView = useChainView();
  useEffect(() => {
    if (!shellShown && chainView.on) chainView.set(false);
  }, [shellShown, chainView.on]);

  // Focus after joining: the room's title, so the keyboard starts at the top of the room, not at <body>.
  const wasShown = useRef(shellShown);
  useEffect(() => {
    if (shellShown && !wasShown.current) requestAnimationFrame(() => document.querySelector<HTMLElement>('.page-title')?.focus({ preventScroll: true }));
    wasShown.current = shellShown;
  }, [shellShown]);

  /** After a sheet or the reveal closes, focus may have nowhere to go back to (the Seal button became "Sealed"). */
  // It waits until that sheet (or the reveal) has finished leaving: focus inside a leaving dialog is lost too. If
  // another dialog has opened meanwhile (the reveal after a match, or the next sheet), that dialog has focus: leave it.
  const refocus = (h: string | null | undefined, leaving: '.sheet-backdrop' | '.reveal' = '.sheet-backdrop') => {
    const gone = [...document.querySelectorAll(leaving)];
    const fix = () => {
      const open = [...document.querySelectorAll('.sheet-backdrop, .reveal')].filter((d) => !gone.includes(d));
      if (open.length) return;
      const a = document.activeElement;
      if (a && a !== document.body && a.isConnected && !a.closest('.sheet-backdrop, .reveal')) return;
      const row = h ? [...document.querySelectorAll<HTMLElement>('.dir-row')].find((r) => r.querySelector('.dir-open')?.getAttribute('aria-label') === `Open @${h}’s profile`) : null;
      const el =
        row?.querySelector<HTMLElement>('.dir-act button') ??
        row?.querySelector<HTMLElement>('.dir-open') ??
        document.querySelector<HTMLElement>('main .page-title') ??
        document.getElementById('main');
      el?.focus({ preventScroll: true });
    };
    let tries = 0;
    const tick = () => {
      if (gone.some((d) => d.isConnected) && tries++ < 20) {
        window.setTimeout(tick, 100);
        return;
      }
      fix();
    };
    window.setTimeout(tick, 120);
  };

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

  // The list only re-renders when its inputs change, so it gets callbacks that never change.
  const openPairRef = useRef<(h: string) => void>(() => {});
  const openPairStable = useCallback((h: string) => openPairRef.current(h), []);

  const sealFromProfile = (r: DirectoryRow) => {
    setProfileFor(null);
    window.setTimeout(() => setTarget(r), 180);
  };

  if (!shellShown) {
    return (
      <Onboard
        mode={mode}
        setMode={setMode}
        engine={engine}
        view={view}
        error={error}
        retry={retry}
        want={want}
        onWatch={() => {
          // Watching shows the profile you came for again, without the seal.
          if (isLive && !joined) pushUrl.current = true;
          writeJoinFor(null);
          setSpectate(true);
          window.scrollTo({ top: 0 });
        }}
      />
    );
  }

  const me = view.directory.find((d) => d.isYou);
  // Everyone you sealed for, including the ones it became mutual with.
  const sealedFor = people.filter((d) => d.youSealed || d.mutual);
  const mutuals = people.filter((d) => d.mutual);
  const pairs = view.pairs ?? [];
  const pairOf = (h: string) => pairs.find((p) => p.handle === h);
  const notesWaiting = pairs.filter((p) => p.theirsIn && !p.mineSent).length;
  const unread = unreadTotal(view);
  const cur = PAGES.find((p) => p.k === page)!;
  const takeSeat = () => {
    if (watching) pushUrl.current = true;
    setSpectate(false);
  };
  openPairRef.current = openPair;
  // A phone can't take a Live seat: Lace is a desktop extension. It gets "send this to my computer" instead.
  const noLaceHere = isLive && touchFirst() && (live?.wallet ?? 'no-wallet') === 'no-wallet';
  const profileRow = profileFor ? (people.find((d) => d.handle === profileFor) ?? null) : null;

  // ---------- shared pieces ----------

  const status = (
    <span
      className={`shell-status mono${view.ready ? ' is-ready' : ''}${isLive ? ' is-live' : ''}`}
      title={isLive ? 'Midnight Preview, read from the public indexer' : 'The contract runs in this tab, and the room lives only here: a reload starts a fresh one. Block numbers are simulated.'}
    >
      <span className={`pulse-dot${view.ready && !(isLive && live?.stale) ? '' : ' is-idle'}`} />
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

  // Live: what the status pill can't say in a word. Reads that keep failing (what's on screen isn't updating), and
  // transactions sent that the indexer hasn't shown yet.
  const lastReadAt = live?.lastRead ? new Date(live.lastRead).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  const liveNotes =
    isLive && live && (live.stale || (live.confirming?.length ?? 0) > 0) ? (
      <span className="live-notes" role="status">
        {live.stale && <span className="live-note is-stale">Not updating{lastReadAt ? `, last read ${lastReadAt}` : ''}. Retrying.</span>}
        {live.confirming?.map((c, i) => (
          <span key={`${c.label}:${c.since}:${i}`} className="live-note">
            <span className="spin" /> {c.label}: confirming
          </span>
        ))}
      </span>
    ) : null;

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
        <span className={`pulse-dot${live?.stale ? ' is-idle' : ''}`} /> You’re watching the live room. Take a seat to seal.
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

  // The toast rises from the bottom (above the tab bar on a phone, bottom right on a desktop), so it never covers a
  // page title, and it sits above sheets. It only informs: clicks pass through it to the Seal button or Send beneath.
  const toastEl = (
    <AnimatePresence>
      {toast && (
        <motion.div
          className="toast"
          role="status"
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 10, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 460, damping: 32 }}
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
    <Directory
      people={people}
      total={memberCount}
      hiddenSeats={hiddenSeats}
      ready={view.ready}
      readError={readError}
      isLive={isLive}
      joined={joined}
      busy={view.busy}
      noSlots={view.slotsLeft === 0}
      keyHint={!mobile}
      initial={filter}
      onSettle={setFilter}
      onOpen={setProfileFor}
      onSeal={setTarget}
      onOpenPair={openPairStable}
    />
  );

  // Live: handles close to the one a link asked for, for a typo ("jun" finds @jun.park and @arjun).
  const near =
    linkNote && 'handle' in linkNote && !linkNote.here && isLive
      ? people.filter((p) => !p.isYou && fold(p.handle).includes(linkNote.handle.slice(0, 3))).slice(0, 3)
      : [];
  const openFromNote = (h: string) => {
    setLinkNote(null);
    setProfileFor(h);
  };
  const linkNoteEl = linkNote && (
    <div className={`link-note${'here' in linkNote && linkNote.here ? ' is-here' : ''}`} role="status">
      <span className="link-note-ico" aria-hidden>
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none">
          <circle cx="7" cy="7" r="4.6" stroke="currentColor" strokeWidth="1.5" />
          <path d="m10.6 10.6 3.2 3.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </span>
      <p className="link-note-t">
        {'bad' in linkNote ? (
          <>
            <b>That link doesn’t name a member.</b> Handles are 2 to 24 letters, numbers, dots, dashes or underscores.
          </>
        ) : linkNote.here ? (
          <>
            <b>@{linkNote.handle} is in the room now.</b>{' '}
            <button type="button" className="link-note-act" onClick={() => openFromNote(linkNote.handle)}>
              Open their profile
            </button>
          </>
        ) : (
          <>
            <b>No member called @{linkNote.handle} in this room yet.</b>{' '}
            {isLive ? (
              <>
                They may not have joined, or the link has a typo.
                {near.length > 0 && (
                  <>
                    {' '}
                    Did you mean{' '}
                    {near.map((p, i) => (
                      <span key={p.handle}>
                        {i > 0 && (i === near.length - 1 ? ' or ' : ', ')}
                        <button type="button" className="link-note-act" onClick={() => openFromNote(p.handle)}>
                          @{p.handle}
                        </button>
                      </span>
                    ))}
                    ?
                  </>
                )}
              </>
            ) : (
              <>
                The Sandbox has only its simulated cast.{' '}
                <button type="button" className="link-note-act" onClick={lookInLive}>
                  Look in the live room
                </button>
              </>
            )}
          </>
        )}
      </p>
      <button type="button" className="next-x" onClick={() => setLinkNote(null)} aria-label="Dismiss">
        <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden>
          <path d="m4 4 8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
    </div>
  );

  const roomPage = (
    <>
      {linkNoteEl}
      {joined && guide && view.ready && <NextStep view={view} first={firstMatch} isLive={isLive} onDismiss={hideGuide} onOpenPair={openPair} onShare={() => setShareOpen(true)} />}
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
                        <span className={ns.hot ? 'is-hot' : ''} data-seal>
                          {ns.hot && <i className="hot-dot" aria-hidden />}
                          {ns.t}
                        </span>
                      </span>
                      <span className="btn sm accent plist-go" data-seal>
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
                        {/* Sealed in chain view too: a public headline here would name whom you sealed for, which the chain never links to you. */}
                        <span data-seal>{hasNote ? 'Note ready' : profileOf(r.profile).headline || 'No headline yet'}</span>
                      </span>
                      {r.mutual ? (
                        <span className="status-pill is-mutual" data-seal>
                          <HalfGlyph state="mutual" /> Mutual
                        </span>
                      ) : (
                        <span className="status-pill" data-seal>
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
    <>
      <button className="card cheat-entry" onClick={() => go('cheat')}>
        <span className="cheat-entry-ico" aria-hidden>
          {PAGES.find((x) => x.k === 'cheat')!.icon}
        </span>
        <span className="cheat-entry-t">
          <b>Try to cheat</b>
          <span>Run the classic attacks against this contract and read its exact refusals.</span>
        </span>
        <Arrow />
      </button>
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
                className={`feed-item${f.mine ? ' is-mine' : ''}${f.history ? ' is-history' : ''}`}
                title={f.history ? 'An earlier move, from before this page opened' : undefined}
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
                {/* Which rows are yours is this device's knowledge, not the ledger's: chain view hatches the tag. A join or a
                    profile edit carries your public profile key, so anyone can link it to your handle: it says "yours"
                    and no more. The rest (seals, answers, matches, notes, stamps) nobody else can trace to you. */}
                {f.history && !f.mine && <span className="feed-earlier">earlier move</span>}
                {f.mine &&
                  (f.circuit === 'admit' || f.circuit === 'setProfile' ? (
                    <span className="feed-mine" data-seal title="Yours. It carries your public profile key, so anyone can tell it is yours.">
                      yours
                    </span>
                  ) : (
                    <span className="feed-mine" data-seal title="Yours. Only you can tell: nothing in it points to you.">
                      {mobile ? 'yours' : 'yours · only you can tell'}
                    </span>
                  ))}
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
    </>
  );

  // ---------- Try to cheat ----------

  const cheatPage = <CheatPage live={isLive} onSandbox={() => setMode('sandbox')} />;

  // ---------- Your seat ----------

  const shareCard = joined && view.ready && <ShareCard handle={view.me} room={ROOM} isLive={isLive} />;

  const seatPage = (
    <div className="cols2">
      {mobile && isLive && shareCard}
      {joined && <SeatProfile engine={engine} view={view} fp={me?.fp} openEdit={editMe} onEditOpened={() => setEditMe(false)} />}
      {!(mobile && isLive) && shareCard}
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
              <p className="seat-key-fp mono">
                <span data-seal>{me ? me.fp : '····'}</span>
              </p>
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
          {!isLive && joined && !confirmReset && (
            <button
              className="btn sm"
              ref={(el) => {
                if (el && refocusReset.current) {
                  refocusReset.current = false;
                  el.focus();
                }
              }}
              onClick={() => setConfirmReset(true)}
              disabled={!view.ready || view.busy}
            >
              Start over
            </button>
          )}
        </div>
        {!isLive && joined && confirmReset && (
          <div className="signout" role="group" aria-labelledby="reset-t">
            <p className="signout-t" id="reset-t">
              Start the Sandbox over?
            </p>
            <p className="signout-d">
              This tab’s room is rebuilt from the start: your seat, your seals{view.matches.length ? `, your ${view.matches.length === 1 ? 'match' : `${view.matches.length} matches`}` : ''}, notes,
              drafts and messages are gone, and no one in it remembers you. Nothing on Midnight changes.
            </p>
            <div className="signout-row">
              <button
                type="button"
                className="btn solid sm"
                autoFocus
                onClick={() => {
                  setConfirmReset(false);
                  // A fresh room starts at the room, not on this page.
                  go('room');
                  void engine?.reset();
                }}
                disabled={!view.ready || view.busy}
              >
                Start over
              </button>
              <button
                type="button"
                className="btn sm ghost"
                onClick={() => {
                  refocusReset.current = true;
                  setConfirmReset(false);
                }}
              >
                Keep my seat
              </button>
            </div>
          </div>
        )}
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
              {/* Chain view: which seat is this device's (the highlighted chip, and yours listed first) is not on the
                  ledger, so every chip looks the same and they keep the room's order. The handles are public. */}
              {(chainView.on ? view.seats : [...view.seats].sort((a, b) => Number(b.handle === home) - Number(a.handle === home))).map((s) => (
                <button
                  key={s.handle}
                  className={`seat-chip${s.handle === view.me && !chainView.on ? ' is-on' : ''}`}
                  onClick={() => engine?.actAs(s.handle)}
                  disabled={!view.ready || view.busy}
                >
                  {s.handle === view.me && !chainView.on && <motion.span layoutId="seat-on" className="seat-chip-bg" transition={SPRING} />}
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
  const body = page === 'room' ? roomPage : page === 'matches' ? matchesPage : page === 'ledger' ? ledgerPage : page === 'cheat' ? cheatPage : seatPage;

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
            onAutoOpen={(h) => go('messages', h, { replace: true })}
            onBack={backToList}
            onOpenPair={openPair}
            onRoom={() => go('room')}
          />
        ) : (
          <>
            <header className="page-head">
              {/* On a phone, Try to cheat sits under the Ledger tab, so it has a way back to it. */}
              {mobile && page === 'cheat' && (
                <button className="pair-back" onClick={() => go('ledger')}>
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
                    <path d="M10 3.5 5.5 8l4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  Ledger
                </button>
              )}
              {page === 'room' ? (
                <div className="page-title-row">
                  <h1 className="page-title" tabIndex={-1}>
                    {cur.title}
                  </h1>
                  {!isLive && mobile && <span className="sandbox-tab mono">Sandbox · lives in this tab</span>}
                  <RoomInfo room={ROOM} isLive={isLive} address={live?.room} onJoin={isLive && !joined ? takeSeat : undefined} />
                </div>
              ) : (
                <h1 className="page-title" tabIndex={-1}>
                  {cur.title}
                </h1>
              )}
              <p className="page-sub">{cur.sub}</p>
            </header>
            {body}
          </>
        )}
      </motion.div>
    </AnimatePresence>
  );

  // One meaning per badge: the room's member count (the chain's number), your mutuals, your unread messages.
  // Who sealed for you is a count on the Matches page and a toast, never this badge.
  const badge = (k: Page) =>
    k === 'room'
      ? view.ready
        ? memberCount
        : null
      : k === 'matches'
        ? view.matches.length || null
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
        onJoin={isLive && !joined ? joinFor : undefined}
        sendHere={noLaceHere}
        room={ROOM}
        isLive={isLive}
        address={live?.room}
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
      <SealSheet
        target={target}
        engine={engine}
        slotsLeft={view.slotsLeft}
        onClose={() => {
          refocus(target?.handle);
          setTarget(null);
        }}
        onSeal={onSeal}
        live={isLive ? { stage: live?.txStage, since: live?.txSince } : undefined}
      />
      {joined && <ShareSheet open={shareOpen} handle={view.me} room={ROOM} isLive={isLive} onClose={() => setShareOpen(false)} />}
      <Reveal
        me={view.me}
        them={reveal}
        block={view.block}
        simulated={!isLive}
        onClose={() => {
          refocus(reveal, '.reveal');
          setReveal(null);
        }}
        onOpen={(h) => {
          setReveal(null);
          openPair(h);
        }}
      />
    </>
  );

  // A keyboard's first Tab: straight to the page, past the navigation.
  const skip = (
    <a
      className="skip-link"
      href="#main"
      onClick={(e) => {
        e.preventDefault();
        document.getElementById('main')?.focus();
      }}
    >
      Skip to content
    </a>
  );

  // ---------- phone ----------

  /** The phone tab a page belongs to: Try to cheat lives under Ledger. */
  const tabOn = (k: Page) => page === k || (k === 'ledger' && page === 'cheat');

  if (mobile) {
    return (
      <div className={`app shell is-mobile${phoneThread ? ' is-thread' : ''}`}>
        {skip}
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
            {/* Day/Night and chain view, where a phone's thumb finds them, not only on the Seat page. */}
            <ChainSwitch compact />
            <ThemeToggle />
          </header>
        )}
        <main id="main" tabIndex={-1} className={`page${phoneThread ? ' is-thread' : ''}`}>
          <ChainLegend />
          {liveNotes && <div className="live-notes-bar">{liveNotes}</div>}
          {errorEl}
          {watchBanner}
          {awayBanner}
          {liveActions}
          {pageEl}
        </main>
        {toastEl}
        <nav className="tabbar" aria-label="App" hidden={phoneThread}>
          {PAGES.filter((t) => t.k !== 'cheat').map((t) => (
            <button
              key={t.k}
              className={`tab${tabOn(t.k) ? ' is-on' : ''}`}
              onClick={() => go(t.k, null)}
              aria-current={page === t.k ? 'page' : tabOn(t.k) ? 'true' : undefined}
              aria-label={
                t.k === 'messages' && unread > 0
                  ? `Messages, ${unread} unread`
                  : t.k === 'matches' && notesWaiting > 0
                    ? `Matches, a note is waiting`
                    : undefined
              }
            >
              {tabOn(t.k) && <motion.span layoutId="tab-pill" className="tab-pill" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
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
      {skip}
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
          {!isLive && <span className="side-room-tab">Lives in this tab. A reload starts a fresh room.</span>}
          {liveNotes}
        </div>

        <nav className="side-nav" aria-label="App">
          <LayoutGroup id="side">
            {PAGES.map((t) => {
              const c = badge(t.k);
              return (
                <button key={t.k} className={`side-item${page === t.k ? ' is-on' : ''}`} onClick={() => go(t.k, null)} aria-current={page === t.k ? 'page' : undefined}>
                  {page === t.k && <motion.span layoutId="side-pill" className="side-pill" transition={SPRING} />}
                  <span className="side-ico">{t.icon}</span>
                  <span>{t.title}</span>
                  {t.k === 'matches' && notesWaiting > 0 && <i className="hot-dot side-hot" title="A note is waiting for you" />}
                  {/* Accent only for something new (unread messages). The Matches count is a total, so it stays neutral. */}
                  {c !== null && (
                    <span className={`side-n mono${t.k === 'messages' ? ' is-mutual' : ''}`} aria-label={t.k === 'messages' ? `${c} unread` : undefined}>
                      {n(c)}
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
                <span className="mono">
                  key <span data-seal>{me ? me.fp : '····'}</span>
                </span>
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
        <main id="main" tabIndex={-1} className={`page${isMessages ? ' is-fill' : ''}`}>
          <ChainLegend />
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
