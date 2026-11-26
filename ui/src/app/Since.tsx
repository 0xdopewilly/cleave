import { useEffect, useState } from 'react';

/** Seconds since `t`, ticking, so a wait always shows it is alive. */
export function Since({ t }: { t?: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  if (!t) return null;
  return <span className="since mono">{Math.max(0, Math.floor((now - t) / 1000))} s</span>;
}

/** The live transaction's current step, e.g. "Approve in Lace · 3 s". */
export function TxStage({ stage, since }: { stage?: string; since?: number }) {
  if (!stage) return null;
  return (
    <p className="tx-stage" role="status" aria-live="polite">
      <span className="spin" /> <span>{stage}</span> <Since t={since} />
    </p>
  );
}
