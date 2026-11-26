import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Engine, EngineView } from './types';

let sandbox: Promise<Engine> | null = null;

/** One Sandbox per tab. The compiled contract and runtime load on first use. */
function getSandbox(): Promise<Engine> {
  if (!sandbox) {
    sandbox = import('./sandbox').then(async ({ SandboxEngine }) => {
      const e = new SandboxEngine();
      await e.init();
      return e;
    });
  }
  return sandbox;
}

const idle: EngineView = {
  ready: false,
  mode: 'sandbox',
  me: 'alice',
  seats: [],
  directory: [],
  sealedForMe: 0,
  slotsLeft: 8,
  matches: [],
  stats: { members: 0, signals: 0, matches: 0 },
  feed: [],
  block: 0,
  busy: false,
};

const noopSub = () => () => {};

export function useEngine(): { engine: Engine | null; view: EngineView; error: string | null } {
  const [engine, setEngine] = useState<Engine | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    getSandbox()
      .then((e) => alive && setEngine(e))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);
  const view = useSyncExternalStore(engine ? engine.subscribe : noopSub, engine ? engine.getView : () => idle);
  return { engine, view, error };
}
