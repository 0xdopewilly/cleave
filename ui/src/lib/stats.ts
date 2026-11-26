import { useEffect, useState } from 'react';

// Live counters from the Mutual contract on Midnight Preview: members, signals
// sealed and mutuals recorded. Only aggregate counters are shown, refreshed on
// an interval, never per-event, so the board can't be used to time someone's move.

export type LedgerStats = { members: number; signals: number; matches: number; block: number | null };
export type StatsState = { status: 'pending' | 'live' | 'offline'; stats: LedgerStats | null };

type Reader = () => Promise<LedgerStats>;
let reader: Reader | null = null;

/** The app installs a reader once it knows the contract address (see app/ledger.ts). */
export function installStatsReader(r: Reader) {
  reader = r;
}

export function useLedgerStats(intervalMs = 20_000): StatsState {
  const [s, setS] = useState<StatsState>({ status: 'pending', stats: null });
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const poll = async () => {
      if (!reader) {
        try {
          const mod = await import('../app/ledger');
          await mod.ensureStatsReader();
        } catch {
          /* the ledger reader is unavailable in this build */
        }
      }
      if (!reader) {
        if (alive) setS({ status: 'offline', stats: null });
        return;
      }
      try {
        const stats = await reader();
        if (alive) setS({ status: 'live', stats });
      } catch {
        if (alive) setS((p) => ({ status: p.stats ? 'live' : 'offline', stats: p.stats }));
      }
      if (alive) timer = window.setTimeout(poll, intervalMs);
    };
    poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [intervalMs]);
  return s;
}
