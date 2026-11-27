// The pure, browser-only parts of src/profile.ts and src/note.ts that the app shell needs
// on first paint: the "open to" labels, byte limits, validation and safe links.
//
// Why a mirror and not an import: src/profile.ts and src/note.ts also import the compiled
// contract, whose module runs compact-runtime (and its WASM) as soon as it loads. Importing
// them here would make the onboarding screen wait for the whole contract runtime.
//
// The mirror can't drift: OPEN_TO, LIMITS and NOTE_LIMITS are typed against the originals'
// literal types, so a changed label or limit in src/ fails `tsc` here. The attachment rules
// need no mirror: src/file-format.ts is pure and contract-free, so it is imported directly.
// SPDX-License-Identifier: Apache-2.0
import type { LIMITS as SrcLimits, OPEN_TO as SrcOpenTo, OpenTo, Profile } from '../../../src/profile';
import type { NOTE_LIMITS as SrcNoteLimits, Note } from '../../../src/note';
import { ROOM_CAST } from '../../../src/room-public';
import { FILE_KINDS, FILE_MAX, isRefHex } from '../../../src/file-format';

export type { OpenTo, Profile, Note };

export const LIMITS: typeof SrcLimits = { headline: 60, about: 140, link: 48 } as const;
export const NOTE_LIMITS: typeof SrcNoteLimits = { text: 160, contact: 40 } as const;
export const OPEN_TO: typeof SrcOpenTo = [
  { key: 'build', label: 'Building together' },
  { key: 'cofound', label: 'Co-founding' },
  { key: 'hire', label: 'Hiring' },
  { key: 'work', label: 'New work' },
  { key: 'invest', label: 'Investing' },
  { key: 'raise', label: 'Raising' },
  { key: 'advise', label: 'Advising' },
  { key: 'talk', label: 'A good conversation' },
] as const;

const enc = new TextEncoder();

/** UTF-8 bytes after trimming, which is what the chain stores. */
export const bytes = (s: string): number => enc.encode(s.trim()).length;

export const emptyProfile = (): Profile => ({ headline: '', about: '', link: '', openTo: [] });
export const emptyNote = (): Note => ({ text: '', contact: '' });

/** Same rules as src/profile.ts profileProblems(). */
export function profileProblems(p: Profile): string[] {
  const out: string[] = [];
  for (const k of ['headline', 'about', 'link'] as const) {
    const n = bytes(p[k]);
    if (n > LIMITS[k]) out.push(`${k[0]!.toUpperCase()}${k.slice(1)} is ${n - LIMITS[k]} bytes too long.`);
  }
  if (p.openTo.some((k) => !OPEN_TO.some((o) => o.key === k))) out.push('Unknown "open to" choice.');
  return out;
}

/** Same rules as src/note.ts noteProblems(). */
export function noteProblems(n: Note): string[] {
  const out: string[] = [];
  const t = bytes(n.text);
  const c = bytes(n.contact);
  if (t > NOTE_LIMITS.text) out.push(`The note is ${t - NOTE_LIMITS.text} bytes too long.`);
  if (c > NOTE_LIMITS.contact) out.push(`The contact is ${c - NOTE_LIMITS.contact} bytes too long.`);
  if (!t && !c && !n.file) out.push('Write a note or a way to reach you.');
  if (
    n.file &&
    (!isRefHex(n.file.ref) ||
      !Object.prototype.hasOwnProperty.call(FILE_KINDS, n.file.kind) ||
      !Number.isInteger(n.file.kb) ||
      n.file.kb < 1 ||
      n.file.kb > FILE_MAX / 1024)
  )
    out.push('The attachment reference is malformed.');
  return out;
}

/** Same rules as src/profile.ts profileHref(): https/http only, never javascript: or data:. */
export function profileHref(link: string): string | undefined {
  const t = link.trim();
  if (!t) return undefined;
  const url = /^https?:\/\//i.test(t) ? t : /^[\w.-]+\.[a-z]{2,}(\/\S*)?$/i.test(t) ? `https://${t}` : undefined;
  if (!url) return undefined;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}

/** A link as people type it: no scheme, no trailing slash. */
export const linkText = (link: string): string => link.trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');

export const openToLabel = (k: OpenTo): string => OPEN_TO.find((o) => o.key === k)?.label ?? k;

/** In OPEN_TO order, so every row reads the same way. */
export const sortedOpenTo = (keys: readonly OpenTo[]): OpenTo[] => OPEN_TO.map((o) => o.key).filter((k) => keys.includes(k));

const CAST = new Set(ROOM_CAST.map((m) => m.handle));
/** The seeded demo cast: fictional builders, labelled as such. */
export const isCast = (handle: string): boolean => CAST.has(handle);

/** Test seats admitted from the command line. Real people never see them. */
export const isHidden = (handle: string): boolean => /^probe[\w.-]*$/.test(handle);

/** A profile that is never undefined, whatever an engine sends. */
export const profileOf = (p?: Partial<Profile> | null): Profile => ({
  headline: p?.headline ?? '',
  about: p?.about ?? '',
  link: p?.link ?? '',
  openTo: p?.openTo ?? [],
});

export const sameNote = (a?: Note, b?: Note): boolean => (a?.text ?? '').trim() === (b?.text ?? '').trim() && (a?.contact ?? '').trim() === (b?.contact ?? '').trim();

// ---------- profile links ----------

/** The handle rule the front door enforces (Onboard.tsx), and the only thing a profile link may carry. */
export const HANDLE = /^[a-z0-9_.-]{2,24}$/;

/** Where shared links point: the deployed site, whose open room is the one people share. */
export const SITE = 'https://cleave-midnight.vercel.app';

/**
 * The path of a member's profile: /u/<handle>. A handle made only of dots ("..") would be a dot segment, which
 * every browser and scanner resolves away, so it uses the query form instead, which readProfileLink also reads.
 */
export const profilePath = (handle: string): string => (/^\.+$/.test(handle) ? `/app?u=${handle}` : `/u/${handle}`);

/** A member's profile link. It carries the public handle and nothing else. */
export const profileUrl = (handle: string): string => `${SITE}${profilePath(handle)}`;

/** The link as people read it: no scheme. */
export const profileUrlText = (handle: string): string => profileUrl(handle).replace(/^https:\/\//, '');

/** What "Share" sends. The promise is the protocol's: one-sided interest stays hidden, a match shows both sides. */
export const shareText = (handle: string, room: string): string =>
  `I'm @${handle} on Cleave, in ${room}. If you'd want to talk, seal a half for me. I only find out it was you if I seal for you too.`;

export type ProfileLink = { handle: string } | { bad: true } | null;

/**
 * The profile a link asks for: /u/<handle>, or /app?u=<handle>. Lowercased, then held to the handle rule.
 * `{ bad }` when a link is there but names no possible handle, so the app can say so without echoing it.
 */
export function readProfileLink(loc: { pathname: string; search: string } = window.location): ProfileLink {
  const m = /^\/u\/([^/]*)\/?$/.exec(loc.pathname);
  let raw: string | null = null;
  if (m) {
    try {
      raw = decodeURIComponent(m[1] ?? '');
    } catch {
      return { bad: true };
    }
  } else if (loc.pathname.startsWith('/u/')) return { bad: true };
  else raw = new URLSearchParams(loc.search).get('u');
  if (raw === null) return null;
  const h = raw.trim().replace(/^@/, '').toLowerCase();
  return HANDLE.test(h) ? { handle: h } : { bad: true };
}

// ---------- finding people ----------

/** Lowercase, with accents taken off, so "sao paulo" finds "São Paulo". */
export const fold = (s: string): string => s.normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();

/**
 * A query as words to find. A word written with @ ("@jun") is a handle: it matches the start of one, and only
 * handles. A lone "@" is no word at all.
 */
export const queryWords = (q: string): string[] =>
  fold(q)
    .split(/\s+/)
    .map((w) => w.replace(/^@+/, '@'))
    .filter((w) => w && w !== '@');

/** Everything a search looks at: handle, headline, about, and what they are open to (key and label). */
export function searchText(handle: string, p: Profile): string {
  return fold([handle, p.headline, p.about, ...p.openTo, ...p.openTo.map((k) => openToLabel(k))].join('\n'));
}

/** True when every word is somewhere in the member's searchable text (an @word: at the start of the handle). */
export const matchesWords = (handle: string, text: string, words: readonly string[]): boolean =>
  words.every((w) => (w.startsWith('@') ? handle.startsWith(w.slice(1)) : text.includes(w)));
