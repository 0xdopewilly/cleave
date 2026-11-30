import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

// "Show chain": re-renders the page as Midnight's public ledger holds it. It is a global switch, reflected on
// <html data-chain> so CSS can hatch what never reaches the ledger and remove the accent without React re-renders.
//
// What is public on purpose stays readable: handles, profiles, key fingerprints, the member directory, the room's
// counts, which circuit ran. What is hatched ([data-seal]) is everything that links this seat to another member or
// says what anyone wrote: who sealed for whom, who matched, notes, files, messages, and which member this device is.
//
// The legend (ChainLegend) sits in the app's page flow, never over a control, and folds to one line.

type ChainView = { on: boolean; toggle: () => void; set: (v: boolean) => void };

const Ctx = createContext<ChainView>({ on: false, toggle: () => {}, set: () => {} });

const FOLD_KEY = 'cleave-chain-legend-folded';
function readFolded(): boolean {
  try {
    return sessionStorage.getItem(FOLD_KEY) === '1';
  } catch {
    return false;
  }
}
function writeFolded(v: boolean) {
  try {
    if (v) sessionStorage.setItem(FOLD_KEY, '1');
    else sessionStorage.removeItem(FOLD_KEY);
  } catch {
    /* storage blocked: it stays as chosen for this page */
  }
}

/**
 * What chain view is, while it is on. The app shows it at the top of the page, in the flow, so it never sits on top of
 * a control; on a desktop it stays in view under the top bar as the page scrolls. It folds to one line (remembered for
 * the tab).
 */
export function ChainLegend() {
  const { on, set } = useContext(Ctx);
  const [folded, setFolded] = useState(readFolded);
  const fold = (v: boolean) => {
    setFolded(v);
    writeFolded(v);
  };
  if (!on) return null;

  if (folded)
    return (
      <div className="chain-legend is-folded" role="status">
        <span className="chain-legend-swatch" aria-hidden />
        <p>
          <strong>Chain view.</strong> <span className="chain-legend-short">Hatched: what never reaches the ledger.</span>
        </p>
        <div className="chain-legend-acts">
          <button type="button" className="chain-legend-fold" onClick={() => fold(false)} aria-expanded="false" aria-label="Show what chain view hides" title="More">
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
              <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          <button type="button" className="chain-legend-off" onClick={() => set(false)}>
            Turn off
          </button>
        </div>
      </div>
    );

  return (
    <div className="chain-legend" role="status">
      <span className="chain-legend-swatch" aria-hidden />
      <p>
        <strong>Chain view.</strong> This is what Midnight’s public ledger holds. Handles and profiles are public on purpose. Hatched bars hide what never
        reaches it: who sealed for whom, who matched, and every note, file and message.
      </p>
      <div className="chain-legend-acts">
        <button type="button" className="chain-legend-fold" onClick={() => fold(true)} aria-expanded="true" aria-label="Fold the chain view legend to one line" title="Fold">
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden>
            <path d="m4 10 4-4 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="chain-legend-off" onClick={() => set(false)}>
          Turn off
        </button>
      </div>
    </div>
  );
}

export function ChainViewProvider({ children }: { children: ReactNode }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    document.documentElement.dataset.chain = on ? 'on' : 'off';
  }, [on]);
  const toggle = useCallback(() => setOn((v) => !v), []);
  const value = useMemo(() => ({ on, toggle, set: setOn }), [on, toggle]);
  return (
    <Ctx.Provider value={value}>
      {children}
    </Ctx.Provider>
  );
}

export const useChainView = () => useContext(Ctx);
