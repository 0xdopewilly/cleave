import { useEffect, useState, useSyncExternalStore } from 'react';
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
  }
  return sandbox;
}

/** One Live engine per tab. Midnight.js and the wallet connector load only when Live is first opened. */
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

export function useEngine(mode: EngineMode = 'sandbox'): { engine: Engine | null; view: EngineView; error: string | null } {
  const [engines, setEngines] = useState<Partial<Record<EngineMode, Engine>>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setError(null);
    (mode === 'live' ? getLive() : getSandbox())
      .then((e) => alive && setEngines((m) => ({ ...m, [mode]: e })))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [mode]);
  // Only the mode on screen keeps its network work going: Live's ledger polling and relay sockets stop in the Sandbox.
  useEffect(() => {
    for (const m of ['sandbox', 'live'] as const) {
      const e = engines[m];
      if (e) m === mode ? e.resume?.() : e.pause?.();
    }
  }, [mode, engines]);
  const engine = engines[mode] ?? null;
  const view = useSyncExternalStore(engine ? engine.subscribe : noopSub, engine ? engine.getView : () => idleViews[mode]);
  return { engine, view, error };
}
