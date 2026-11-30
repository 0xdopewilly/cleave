import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';

// Live counters from the Cleave contract on Midnight Preview: members, signals
// sealed and mutuals recorded. Only aggregate counters are shown, refreshed on
// an interval, never per-event, so the board can't be used to time someone's move.
//
// Two shared pollers, one request each per interval however many components
// read them, and both stop while the tab is hidden or nothing on screen needs them:
// - the block height, one tiny GraphQL query with no WASM (the hero's chip);
// - the full counters, which decode the contract state with the onchain runtime,
//   so the ~400 KB WASM module loads only once the Midnight section comes near.

export type LedgerStats = { members: number; signals: number; matches: number; block: number | null };
export type StatsState = { status: 'pending' | 'live' | 'offline'; stats: LedgerStats | null };
export type BlockState = { status: 'pending' | 'live' | 'offline'; block: number | null };

type Reader = () => Promise<LedgerStats>;
let reader: Reader | null = null;

/** The app installs a reader once it knows the contract address (see app/ledger.ts). */
export function installStatsReader(r: Reader) {
  reader = r;
}

/** The Preview indexer, as in app/ledger.ts (not imported from there: that module pulls in the WASM runtime). */
const INDEXER = 'https://indexer.preview.midnight.network/api/v4/graphql';
const EVERY = 20_000;

type Snap<T> = { status: 'pending' | 'live' | 'offline'; value: T | null };

function createPoller<T>(read: () => Promise<T>, every: number) {
  let snap: Snap<T> = { status: 'pending', value: null };
  const subs = new Set<() => void>();
  let users = 0;
  let timer = 0;
  let busy = false;
  let lastAt = 0;

  const set = (s: Snap<T>) => {
    snap = s;
    subs.forEach((f) => f());
  };
  const schedule = () => {
    window.clearTimeout(timer);
    timer = 0;
    if (!users || document.hidden || busy) return;
    timer = window.setTimeout(tick, Math.max(0, lastAt + every - Date.now()));
  };
  const tick = async () => {
    timer = 0;
    if (!users || document.hidden || busy) return;
    busy = true;
    try {
      set({ status: 'live', value: await read() });
    } catch {
      set({ status: snap.value !== null ? 'live' : 'offline', value: snap.value });
    }
    lastAt = Date.now();
    busy = false;
    schedule();
  };
  // A hidden tab asks nothing; coming back reads at once if the last answer is older than the interval.
  const onVisibility = () => schedule();

  return {
    subscribe(f: () => void) {
      subs.add(f);
      return () => void subs.delete(f);
    },
    get: () => snap,
    /** Another source saw a value first (the full read also carries the block height). */
    offer(v: T) {
      set({ status: 'live', value: v });
    },
    start() {
      if (users++ === 0) {
        document.addEventListener('visibilitychange', onVisibility);
        schedule();
      }
    },
    stop() {
      if (--users === 0) {
        window.clearTimeout(timer);
        timer = 0;
        document.removeEventListener('visibilitychange', onVisibility);
      }
    },
  };
}

const blocks = createPoller<number>(async () => {
  const r = await fetch(INDEXER, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: '{ block { height } }' }),
  });
  if (!r.ok) throw new Error(`indexer ${r.status}`);
  const h = ((await r.json()) as { data?: { block?: { height?: unknown } } }).data?.block?.height;
  if (typeof h !== 'number') throw new Error('no block height');
  return h;
}, EVERY);

const ledger = createPoller<LedgerStats>(async () => {
  if (!reader) {
    const mod = await import('../app/ledger');
    await mod.ensureStatsReader();
  }
  if (!reader) throw new Error('the ledger reader is unavailable in this build');
  const s = await reader();
  if (s.block) blocks.offer(s.block);
  return s;
}, EVERY);

/** True once `ref` comes within `margin` of the viewport, and while it stays there. Without a ref, always true. */
function useNear(ref: RefObject<Element | null> | undefined, margin: string) {
  const [near, setNear] = useState(!ref);
  useEffect(() => {
    const el = ref?.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return setNear(true);
    const io = new IntersectionObserver(([e]) => setNear(!!e?.isIntersecting), { rootMargin: margin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, margin]);
  return near;
}

function usePoller<T>(p: ReturnType<typeof createPoller<T>>, active: boolean): Snap<T> {
  const snap = useSyncExternalStore(p.subscribe, p.get, p.get);
  useEffect(() => {
    if (!active) return;
    p.start();
    return () => p.stop();
  }, [p, active]);
  return snap;
}

/** The latest block on Preview, polled while `ref` (if given) is on screen. Loads no WASM. */
export function useBlockHeight(ref?: RefObject<Element | null>): BlockState {
  const s = usePoller(blocks, useNear(ref, '0px'));
  return { status: s.status, block: s.value };
}

/** The open room's counters, polled while `ref` (if given) is within about a screen of the viewport. */
export function useLedgerStats(ref?: RefObject<Element | null>): StatsState {
  const s = usePoller(ledger, useNear(ref, '600px 0px'));
  return { status: s.status, stats: s.value };
}
