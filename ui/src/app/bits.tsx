import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';
import { isCast, linkText, openToLabel, profileHref, sortedOpenTo, type OpenTo, type Profile } from './profileKit';

// Small pieces the app shares: rolling counters, initials avatars, the half-disc status glyph,
// and the parts every profile is drawn from (open-to chips, the link, the demo tag, the card).

/** A number that rolls to its new value inside a clipped line. */
export function Roll({ value, className = '' }: { value: number | string; className?: string }) {
  return (
    <span className={`roll-num ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={String(value)}
          initial={{ y: '100%' }}
          animate={{ y: '0%' }}
          exit={{ y: '-100%' }}
          transition={{ duration: 0.55, ease: EASE_OUT }}
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}

/** Initials in a disc. Mutual members get the vermilion ring. */
export function Avatar({ handle, mutual = false, size = 34 }: { handle: string; mutual?: boolean; size?: number }) {
  return (
    <span className={`app-ava${mutual ? ' is-mutual' : ''}`} style={{ width: size, height: size, fontSize: size * 0.36 }} aria-hidden data-seal>
      {(handle || '··').slice(0, 2).toUpperCase()}
    </span>
  );
}

/** The mark as a status glyph: half a disc = you sealed a half; a whole vermilion disc = mutual. */
export function HalfGlyph({ state }: { state: 'half' | 'mutual' }) {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" className={`half-glyph is-${state}`} aria-hidden>
      <circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" strokeWidth="1.3" />
      <path d="M7.4 1.75a6.25 6.25 0 0 0 0 12.5z" fill="currentColor" />
      {state === 'mutual' && <path d="M8.6 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor" />}
    </svg>
  );
}

/** The seeded cast are fictional builders. Say so, quietly. */
export function DemoTag({ handle }: { handle: string }) {
  if (!isCast(handle)) return null;
  return (
    <span className="demo-tag" title="A fictional member, seeded for the demo">
      demo
    </span>
  );
}

/** What a member is open to, in a fixed order. `max` keeps rows to one line. */
export function OpenToChips({ keys, max, className = '' }: { keys: readonly OpenTo[]; max?: number; className?: string }) {
  const all = sortedOpenTo(keys);
  if (!all.length) return null;
  const shown = max ? all.slice(0, max) : all;
  const more = all.length - shown.length;
  return (
    <span className={`ot-chips ${className}`}>
      {shown.map((k) => (
        <span key={k} className="ot-chip">
          {openToLabel(k)}
        </span>
      ))}
      {more > 0 && <span className="ot-chip is-more">+{more}</span>}
    </span>
  );
}

/** A member's link: a real anchor only when it is a safe http(s) URL, bare text otherwise. */
export function ProfileLink({ link }: { link: string }) {
  const t = link.trim();
  if (!t) return null;
  const href = profileHref(t);
  if (!href)
    return (
      <span className="pf-link is-text mono" title="Not a web link, so it is shown as text">
        {t}
      </span>
    );
  return (
    <a className="pf-link mono" href={href} target="_blank" rel="noopener noreferrer nofollow">
      <span>{linkText(t)}</span>
      <svg viewBox="0 0 12 12" width="11" height="11" fill="none" aria-hidden>
        <path d="M4 2.5h5.5V8M9.5 2.5 3 9" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </a>
  );
}

/** A tag that sits next to a handle. */
export function YouTag() {
  return <span className="you-tag">you</span>;
}

/** A member as the room sees them: handle, key, headline, open to, about, link. */
export function ProfileCard({
  handle,
  profile,
  fp,
  you = false,
  mutual = false,
  compact = false,
  label,
}: {
  handle: string;
  profile: Profile;
  fp?: string;
  you?: boolean;
  mutual?: boolean;
  compact?: boolean;
  /** A small caption above the card's identity line ("You", "Them"). */
  label?: string;
}) {
  const empty = !profile.headline.trim() && !profile.about.trim() && !profile.link.trim() && !profile.openTo.length;
  return (
    <div className={`pf-card${compact ? ' is-compact' : ''}${mutual ? ' is-mutual' : ''}`}>
      {label && <span className="label pf-cap">{label}</span>}
      <div className="pf-id">
        <Avatar handle={handle} mutual={mutual} size={compact ? 40 : 52} />
        <div className="pf-id-t">
          <p className="pf-handle">
            <span data-seal>@{handle}</span>
            {you && <YouTag />}
            <DemoTag handle={handle} />
          </p>
          {fp && <p className="pf-fp mono">key {fp}</p>}
        </div>
      </div>
      {empty ? (
        <p className="pf-empty">No profile yet.</p>
      ) : (
        <>
          {profile.headline.trim() && <p className="pf-headline">{profile.headline}</p>}
          {profile.openTo.length > 0 && <OpenToChips keys={profile.openTo} />}
          {profile.about.trim() && <p className="pf-about">{profile.about}</p>}
          <ProfileLink link={profile.link} />
        </>
      )}
    </div>
  );
}

/** A value with a copy button, for contacts and keys. */
export function CopyChip({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`copy-chip mono${done ? ' is-done' : ''}`}
      aria-label={`Copy ${label ?? text}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1600);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      <span className="copy-chip-t">{text}</span>
      <span className="copy-chip-b">{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

/** A byte counter for a field the chain stores in fixed space. */
export function ByteCount({ n, max }: { n: number; max: number }) {
  return (
    <span className={`bytes mono${n > max ? ' is-over' : n > max * 0.85 ? ' is-near' : ''}`} aria-label={`${n} of ${max} bytes`}>
      {n}/{max}
    </span>
  );
}
