import './ticker.css';

// A ticker of guarantees, not statistics: things that are true by construction.
const ITEMS = [
  'Names on chain: none',
  'Targets on chain: none',
  'One-sided signals revealed: 000000',
  'Mutuals: visible to the two of you',
  'Halves per member: 8',
  'One half per person',
  'Proofs: zero-knowledge',
];

export function Ticker() {
  const row = (hidden: boolean) => (
    <div className="ticker-row" aria-hidden={hidden}>
      {ITEMS.map((t) => (
        <span key={t} className="ticker-item">
          <span className="ticker-dot">⊕</span>
          {t}
        </span>
      ))}
    </div>
  );
  return (
    <div className="ticker" role="marquee" aria-label={ITEMS.join('. ')}>
      <div className="ticker-track">
        {row(false)}
        {row(true)}
      </div>
    </div>
  );
}
