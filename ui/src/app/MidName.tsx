/**
 * A file name that cuts in the middle when it doesn't fit, so the end and the extension stay readable:
 * "Quarterly-revenue-fore…-final-v3.pdf". The full name is the tooltip and what a screen reader hears.
 * Chain view hatches it: a file's name is inside the sealed file and never reaches the ledger.
 */
export function MidName({ name, className = '' }: { name: string; className?: string }) {
  const dot = name.lastIndexOf('.');
  const keep = Math.min(name.length, Math.max(10, dot > 0 ? name.length - dot + 6 : 10));
  const cut = name.length > 18 ? name.length - keep : name.length;
  return (
    <b className={`mid-name ${className}`} title={name} data-seal>
      <span className="mid-a">{name.slice(0, cut)}</span>
      {cut < name.length && <span className="mid-b">{name.slice(cut)}</span>}
    </b>
  );
}
