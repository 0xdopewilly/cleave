import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

// "Show chain": re-renders the page as the ledger sees it. It is a global
// switch, reflected on <html data-chain> so CSS can drop names into the sealed
// face and remove the accent without React re-renders.

type ChainView = { on: boolean; toggle: () => void; set: (v: boolean) => void };

const Ctx = createContext<ChainView>({ on: false, toggle: () => {}, set: () => {} });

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
      {on && (
        <div className="chain-legend" role="status">
          <span className="chain-legend-swatch" aria-hidden />
          <p>
            <strong>Chain view.</strong> This is what Midnight’s public ledger holds. Hatched bars hide what never reaches it: names, who sealed for
            whom, notes in the clear.
          </p>
          <button type="button" className="chain-legend-off" onClick={() => setOn(false)}>
            Turn off
          </button>
        </div>
      )}
    </Ctx.Provider>
  );
}

export const useChainView = () => useContext(Ctx);
