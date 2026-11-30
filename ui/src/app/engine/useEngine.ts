import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import type { Engine, EngineView } from './types';

export type EngineMode = 'sandbox' | 'live';

let sandbox: Promise<Engine> | null = null;
let live: Promise<Engine> | null = null;

/** One Sandbox per tab. The compiled contract and runtime load on first use. */
function getSandbox(): Promise<Engine> {
  if (!sandbox) {
    sandbox = import('./sandbox').then(async ({ SandboxEngine }) => {
      const e = new SandboxEngine();
      // QA hook: with ?debug in the URL, the Sandbox engine is reachable as window.__cleaveSandbox.
      // Sandbox only: it holds demo keys. The Live engine is never exposed.
      try {
        if (new URLSearchParams(window.location.search).has('debug')) (window as unknown as { __cleaveSandbox?: unknown }).__cleaveSandbox = e;
      } catch {
        /* no window */
      }
      await e.init();
      return e;
    });
    // A chunk or WASM download that failed is tried again on the next request instead of staying failed.
    sandbox.catch(() => {
      sandbox = null;
    });
  }
  return sandbox;
}

/**
 * One Live engine per tab. It loads when Live is first opened; Midnight.js and the wallet connector (live-wallet.ts)
 * load later still, only once a wallet is found or Connect is pressed. A failed load is tried again on the next request.
 */
function getLive(): Promise<Engine> {
  if (!live) {
    live = import('./live').then(async ({ LiveEngine }) => {
      const e = new LiveEngine();
      await e.init();
      return e;
    });
    live.catch(() => {
      live = null;
    });
  }
  return live;
}

const idle = (mode: EngineMode): EngineView => ({
  ready: false,
  mode,
  me: mode === 'live' ? 'you' : 'alice',
  seats: [],
  directory: [],
  sealedForMe: 0,
  slotsLeft: 8,
  matches: [],
  pairs: [],
  stats: { members: 0, signals: 0, matches: 0 },
  feed: [],
  block: 0,
  busy: false,
});

const idleViews = { sandbox: idle('sandbox'), live: idle('live') };
const noopSub = () => () => {};

/** Automatic tries after a failed load, before it waits for retry() or the browser coming back online. */
const AUTO_RETRY_MS = [2_000, 6_000];

/**
 * The engine for `mode`, its view, and the load error if it failed. A failed load (a chunk or WASM file that didn't
 * download) is tried again by itself twice, again whenever the browser comes back online, and on retry(). If a retry
 * keeps failing the same way, the browser may be holding on to the failed module: offer a page reload.
 */
export function useEngine(mode: EngineMode = 'sandbox'): { engine: Engine | null; view: EngineView; error: string | null; retry: () => void } {
  const [engines, setEngines] = useState<Partial<Record<EngineMode, Engine>>>({});
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  useEffect(() => {
    let alive = true;
    let timer = 0;
    setError(null);
    (mode === 'live' ? getLive() : getSandbox())
      .then((e) => alive && setEngines((m) => ({ ...m, [mode]: e })))
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        const wait = AUTO_RETRY_MS[attempt];
        if (wait !== undefined) timer = window.setTimeout(() => alive && setAttempt((a) => a + 1), wait);
      });
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [mode, attempt]);
  // Offline when it failed: try again the moment the connection is back.
  useEffect(() => {
    if (!error) return;
    const on = () => setAttempt((a) => a + 1);
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [error]);
  // Only the mode on screen keeps its network work going: Live's ledger polling and relay sockets stop in the Sandbox.
  useEffect(() => {
    for (const m of ['sandbox', 'live'] as const) {
      const e = engines[m];
      if (e) m === mode ? e.resume?.() : e.pause?.();
    }
  }, [mode, engines]);
  const engine = engines[mode] ?? null;
  const view = useSyncExternalStore(engine ? engine.subscribe : noopSub, engine ? engine.getView : () => idleViews[mode]);
  return { engine, view, error, retry };
}
