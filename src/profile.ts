// Public profiles: what a member shows the room. Stored on chain at H(7, pk) as
// Vector<8, Bytes<32>> (256 bytes), written at admit() and by setProfile().
// Profiles are public by design. They help you decide who to seal for; your
// seals themselves stay private.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: no node:* imports.
//
// Layout (256 bytes): [version=1][openTo bits][len][headline][len][about][len][link], zero-padded.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../contract/index.js';

export const PROFILE_BYTES = 256;
export const PROFILE_VERSION = 1;
export const LIMITS = { headline: 60, about: 140, link: 48 } as const;

/** What a member is open to. Public, and about them in general, never about a specific person. */
export const OPEN_TO = [
  { key: 'build', label: 'Building together' },
  { key: 'cofound', label: 'Co-founding' },
  { key: 'hire', label: 'Hiring' },
  { key: 'work', label: 'New work' },
  { key: 'invest', label: 'Investing' },
  { key: 'raise', label: 'Raising' },
  { key: 'advise', label: 'Advising' },
  { key: 'talk', label: 'A good conversation' },
] as const;
export type OpenTo = (typeof OPEN_TO)[number]['key'];

export interface Profile {
  headline: string;
  about: string;
  link: string;
  openTo: OpenTo[];
}

export const emptyProfile = (): Profile => ({ headline: '', about: '', link: '', openTo: [] });

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

/** Problems with a profile, as messages a person can act on. Empty when it fits. */
export function profileProblems(p: Profile): string[] {
  const out: string[] = [];
  for (const k of ['headline', 'about', 'link'] as const) {
    const n = enc.encode(p[k].trim()).length;
    if (n > LIMITS[k]) out.push(`${k[0]!.toUpperCase()}${k.slice(1)} is ${n - LIMITS[k]} bytes too long.`);
  }
  if (p.openTo.some((k) => !OPEN_TO.some((o) => o.key === k))) out.push('Unknown "open to" choice.');
  return out;
}

/** Encodes a profile into the 8 × 32 bytes the contract stores. Throws when it doesn't fit. */
export function encodeProfile(p: Profile): Uint8Array[] {
  const problems = profileProblems(p);
  if (problems.length) throw new Error(problems.join(' '));
  const out = new Uint8Array(PROFILE_BYTES);
  out[0] = PROFILE_VERSION;
  out[1] = OPEN_TO.reduce((bits, o, i) => (p.openTo.includes(o.key) ? bits | (1 << i) : bits), 0);
  let at = 2;
  for (const k of ['headline', 'about', 'link'] as const) {
    const b = enc.encode(p[k].trim());
    out[at++] = b.length;
    out.set(b, at);
    at += b.length;
  }
  return Array.from({ length: 8 }, (_, i) => out.slice(i * 32, i * 32 + 32));
}

/** Decodes stored profile bytes. Anything malformed decodes to what can be read, never throws. */
export function decodeProfile(cells: readonly Uint8Array[]): Profile {
  const b = new Uint8Array(PROFILE_BYTES);
  cells.slice(0, 8).forEach((c, i) => b.set(c.slice(0, 32), i * 32));
  if (b[0] !== PROFILE_VERSION) return emptyProfile();
  const openTo = OPEN_TO.filter((_, i) => (b[1]! >> i) & 1).map((o) => o.key);
  let at = 2;
  const field = (max: number): string => {
    const n = Math.min(b[at] ?? 0, max, PROFILE_BYTES - at - 1);
    const s = dec.decode(b.slice(at + 1, at + 1 + n));
    at += 1 + n;
    return s;
  };
  const headline = field(LIMITS.headline);
  const about = field(LIMITS.about);
  const link = field(LIMITS.link);
  return { headline, about, link, openTo };
}

/** Where `pk`'s profile lives on chain. */
export const profileKey = (pk: JubjubPoint): Uint8Array => pureCircuits.profileKey(pk);

/** The member's public profile, or undefined if none is stored. */
export function profileOf(ledger: Ledger, pk: JubjubPoint): Profile | undefined {
  const k = profileKey(pk);
  if (!ledger.profiles.member(k)) return undefined;
  return decodeProfile(ledger.profiles.lookup(k));
}

/** A safe link for display: https only, or a bare handle shown as text. */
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
