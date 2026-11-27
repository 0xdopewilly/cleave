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
