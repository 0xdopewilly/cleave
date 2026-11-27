// Cleave: codec units. Public profiles (src/profile.ts), sealed notes
// (src/note.ts) and the open demo room's data (src/room-public.ts).
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Ledger } from '../../contract/index.js';
import * as M from '../cleave.js';
import {
  decodeProfile,
  emptyProfile,
  encodeProfile,
  LIMITS,
  OPEN_TO,
  PROFILE_BYTES,
  profileHref,
  profileProblems,
  type OpenTo,
  type Profile,
} from '../profile.js';
import { NOTE_BYTES, NOTE_LIMITS, noteIndex, noteProblems, openNote, pairNotes, sealNote, type Note } from '../note.js';
import { ROOM_CAST, ROOM_LABEL, ROOM_NOTES, ROOM_SEEDS, roomAdminSecret } from '../room-public.js';
import { rng } from './harness.js';

const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
const flat = (cells: readonly Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(cells.reduce((n, c) => n + c.length, 0));
  let at = 0;
  for (const c of cells) {
    out.set(c, at);
    at += c.length;
  }
  return out;
};
const cellsOf = (b: Uint8Array): Uint8Array[] => Array.from({ length: b.length / 32 }, (_, i) => b.slice(i * 32, i * 32 + 32));
/** Profiles decode with "open to" in the canonical OPEN_TO order, without repeats. */
const canonical = (p: Profile): Profile => ({ ...p, openTo: OPEN_TO.map((o) => o.key).filter((k) => p.openTo.includes(k)) });

describe('profile encoding', () => {
  const full: Profile = {
    headline: 'Staff engineer · ZK circuits',
    about: 'Ten years of backend, two of Compact.',
    link: 'github.com/alice',
    openTo: ['build', 'cofound'],
  };

  it('round-trips a profile through 8 cells of 32 bytes, starting with the layout version', () => {
    const cells = encodeProfile(full);
    expect(cells).toHaveLength(8);
    for (const c of cells) expect(c).toHaveLength(32);
    expect(cells[0]![0]).toBe(1);
    expect(decodeProfile(cells)).toEqual(full);
    expect(decodeProfile(encodeProfile(emptyProfile()))).toEqual(emptyProfile());
  });

  it('round-trips unicode, and trims surrounding spaces', () => {
    const p: Profile = { headline: '  Дизайнер · 设计师 · ✨  ', about: 'Café, naïve, 🦊🌙, עברית', link: 'example.com/ü', openTo: ['talk'] };
    expect(decodeProfile(encodeProfile(p))).toEqual({ ...p, headline: 'Дизайнер · 设计师 · ✨' });
  });

  it('stores every "open to" choice in one byte, in a fixed order', () => {
    const every = [...OPEN_TO.map((o) => o.key)].reverse() as OpenTo[];
    const cells = encodeProfile({ ...emptyProfile(), openTo: every });
    expect(cells[0]![1]).toBe(0xff);
    expect(decodeProfile(cells).openTo).toEqual(OPEN_TO.map((o) => o.key));
    expect(decodeProfile(encodeProfile({ ...emptyProfile(), openTo: ['talk', 'build', 'build'] })).openTo).toEqual(['build', 'talk']);
  });

  it('accepts each field at its byte limit together, and refuses one byte more with a clear message', () => {
    const atLimit: Profile = { headline: 'h'.repeat(LIMITS.headline), about: 'a'.repeat(LIMITS.about), link: 'l'.repeat(LIMITS.link), openTo: [] };
    expect(profileProblems(atLimit)).toEqual([]);
    expect(decodeProfile(encodeProfile(atLimit))).toEqual(atLimit);
    expect(profileProblems({ ...atLimit, headline: 'h'.repeat(61) })).toEqual(['Headline is 1 bytes too long.']);
    expect(profileProblems({ ...atLimit, about: 'a'.repeat(141), link: 'l'.repeat(50) })).toEqual([
      'About is 1 bytes too long.',
      'Link is 2 bytes too long.',
    ]);
    expect(() => encodeProfile({ ...atLimit, link: 'l'.repeat(49) })).toThrow('Link is 1 bytes too long.');
  });

  it('counts bytes, not characters', () => {
    expect(profileProblems({ ...emptyProfile(), headline: '€'.repeat(20) })).toEqual([]); // 60 bytes
    expect(profileProblems({ ...emptyProfile(), headline: '€'.repeat(21) })).toEqual(['Headline is 3 bytes too long.']);
  });

  it('refuses an unknown "open to" choice', () => {
    const p = { ...emptyProfile(), openTo: ['build', 'lurk'] as unknown as OpenTo[] };
    expect(profileProblems(p)).toEqual(['Unknown "open to" choice.']);
    expect(() => encodeProfile(p)).toThrow('Unknown "open to" choice.');
  });
});

describe('profile decoding never throws', () => {
  const checkShape = (p: Profile) => {
    expect(p.headline.length).toBeLessThanOrEqual(LIMITS.headline);
    expect(p.about.length).toBeLessThanOrEqual(LIMITS.about);
    expect(p.link.length).toBeLessThanOrEqual(LIMITS.link);
    for (const k of p.openTo) expect(OPEN_TO.map((o) => o.key)).toContain(k);
  };

  it('reads an unknown layout version, no cells, or all zeros as an empty profile', () => {
    const cells = encodeProfile({ ...emptyProfile(), headline: 'hi' });
    cells[0]![0] = 2;
    expect(decodeProfile(cells)).toEqual(emptyProfile());
    expect(decodeProfile([])).toEqual(emptyProfile());
    expect(decodeProfile(Array.from({ length: 8 }, () => new Uint8Array(32)))).toEqual(emptyProfile());
  });

  it('reads 500 random byte strings without throwing, and keeps every field within its limit', () => {
    const rand = rng(42);
    for (let i = 0; i < 500; i++) {
      const b = Uint8Array.from({ length: PROFILE_BYTES }, () => Math.floor(rand() * 256));
      if (i % 2 === 0) b[0] = 1; // half claim the current layout
      checkShape(decodeProfile(cellsOf(b)));
    }
  });

  it('reads short, long, missing and extra cells, oversized lengths and invalid UTF-8 without throwing', () => {
    const b = new Uint8Array(PROFILE_BYTES);
    b.set([1, 0xff, 255, 0xff, 0xfe, 0xc3]); // claims 255 headline bytes; invalid UTF-8
    const p = decodeProfile(cellsOf(b));
    checkShape(p);
    expect(p.headline.startsWith('�')).toBe(true);
    for (const cells of [
      [Uint8Array.from([1, 0, 40, 65])],
      Array.from({ length: 3 }, () => bytes(5)),
      Array.from({ length: 12 }, () => bytes(40)),
    ]) {
      cells[0]![0] = 1;
      expect(() => checkShape(decodeProfile(cells))).not.toThrow();
    }
  });
});

describe('profile links', () => {
  it('allows http and https links, and turns bare domains into https', () => {
    expect(profileHref('https://x.com/bob')).toBe('https://x.com/bob');
    expect(profileHref('  HTTP://Example.com/a?b=1  ')).toBe('http://example.com/a?b=1');
    expect(profileHref('github.com/alice')).toBe('https://github.com/alice');
    expect(profileHref('acme.example')).toBe('https://acme.example/');
    expect(profileHref('a.co/<script>')).toBe('https://a.co/%3Cscript%3E');
  });

  it('refuses every other scheme and anything that is not a link', () => {
    const bad = [
      '',
      '   ',
      'javascript:alert(1)',
      'JavaScript://x.com/%0aalert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      'file:///etc/passwd',
      'ftp://x.com',
      'mailto:a@b.co',
      '//evil.com',
      'https://',
      '@bob',
      'not a link',
      'localhost',
    ];
    for (const link of bad) expect(profileHref(link), link).toBeUndefined();
  });
});

describe('sealed notes', () => {
  const [a, b, c] = [M.newIdentity(), M.newIdentity(), M.newIdentity()];
  const note: Note = { text: 'Your proof-size numbers were great. Want to compare notes?', contact: 'a@example.com' };

  it('round-trip for the pair, in both directions, unicode included', async () => {
    const uni: Note = { text: 'Ça marche 👍 — 来週話しましょう', contact: 't.me/ünï' };
    const fromA = await sealNote(a.secretKey, b.publicKey, note);
    const fromB = await sealNote(b.secretKey, a.publicKey, uni);
    expect(await openNote(b.secretKey, a.publicKey, a.publicKey, fromA)).toEqual(note);
    expect(await openNote(a.secretKey, b.publicKey, a.publicKey, fromA)).toEqual(note); // the author can reread it
    expect(await openNote(a.secretKey, b.publicKey, b.publicKey, fromB)).toEqual(uni);
  });

  it('round-trips a note at both limits, and trims spaces', async () => {
    const max: Note = { text: '€'.repeat(Math.floor(NOTE_LIMITS.text / 3)) + 'x'.repeat(NOTE_LIMITS.text % 3), contact: 'c'.repeat(NOTE_LIMITS.contact) };
    expect(new TextEncoder().encode(max.text)).toHaveLength(NOTE_LIMITS.text);
    expect(await openNote(b.secretKey, a.publicKey, a.publicKey, await sealNote(a.secretKey, b.publicKey, max))).toEqual(max);
    const padded = await sealNote(a.secretKey, b.publicKey, { text: '  hi  ', contact: ' x ' });
    expect(await openNote(b.secretKey, a.publicKey, a.publicKey, padded)).toEqual({ text: 'hi', contact: 'x' });
  });

  it('does not open for a third party or under the wrong author', async () => {
    const cells = await sealNote(a.secretKey, b.publicKey, note);
    await expect(openNote(c.secretKey, a.publicKey, a.publicKey, cells)).rejects.toThrow();
    await expect(openNote(c.secretKey, b.publicKey, a.publicKey, cells)).rejects.toThrow();
    await expect(openNote(b.secretKey, a.publicKey, b.publicKey, cells)).rejects.toThrow(); // B is not the author
  });

  it('does not open once any byte of the IV, ciphertext or tag is changed', async () => {
    const cells = await sealNote(a.secretKey, b.publicKey, note);
    for (const i of [0, 11, 12, 100, 239, 240, 255]) {
      const b2 = flat(cells);
      b2[i] = b2[i]! ^ 0x01;
      await expect(openNote(b.secretKey, a.publicKey, a.publicKey, cellsOf(b2)), `byte ${i}`).rejects.toThrow();
    }
  });

  it('is always 256 bytes in 8 cells, whatever the length, with a fresh IV each time', async () => {
    const short = await sealNote(a.secretKey, b.publicKey, { text: '', contact: 'x' });
    const long = await sealNote(a.secretKey, b.publicKey, { text: 't'.repeat(NOTE_LIMITS.text), contact: 'c'.repeat(NOTE_LIMITS.contact) });
    for (const cells of [short, long]) {
      expect(cells).toHaveLength(8);
      for (const cell of cells) expect(cell).toHaveLength(32);
      expect(flat(cells)).toHaveLength(NOTE_BYTES);
    }
    const again = await sealNote(a.secretKey, b.publicKey, { text: '', contact: 'x' });
    expect(M.toHex(flat(again))).not.toBe(M.toHex(flat(short)));
    expect(M.toHex(flat(again).slice(0, 12))).not.toBe(M.toHex(flat(short).slice(0, 12)));
  });

  it('refuses notes over the limits or with nothing in them', async () => {
    expect(noteProblems({ text: 't'.repeat(NOTE_LIMITS.text + 1), contact: '' })).toEqual(['The note is 1 bytes too long.']);
    expect(noteProblems({ text: '€'.repeat(54), contact: 'c'.repeat(42) })).toEqual([
      'The note is 2 bytes too long.',
      'The contact is 2 bytes too long.',
    ]);
    expect(noteProblems({ text: '  ', contact: ' ' })).toEqual(['Write a note or a way to reach you.']);
    await expect(sealNote(a.secretKey, b.publicKey, { text: '', contact: '' })).rejects.toThrow('Write a note or a way to reach you.');
  });

  it("puts each author's note where both of the pair, and only they, will look", async () => {
    const hex = (x: Uint8Array) => M.toHex(x);
    const aNote = noteIndex(a.secretKey, b.publicKey, a.publicKey);
    expect(hex(noteIndex(b.secretKey, a.publicKey, a.publicKey))).toBe(hex(aNote));
    expect(hex(noteIndex(a.secretKey, b.publicKey, b.publicKey))).not.toBe(hex(aNote));
    expect(hex(noteIndex(c.secretKey, b.publicKey, a.publicKey))).not.toBe(hex(aNote));

    // A note copied into the other author's place does not open there.
    const cells = await sealNote(a.secretKey, b.publicKey, note);
    const bNote = noteIndex(a.secretKey, b.publicKey, b.publicKey);
    const notes = new Map([[hex(bNote), cells]]);
    const ledger = {
      notes: { member: (k: Uint8Array) => notes.has(hex(k)), lookup: (k: Uint8Array) => notes.get(hex(k))! },
    } as unknown as Ledger;
    expect(await pairNotes(ledger, a.secretKey, b.publicKey)).toEqual({});
  });
});

describe('open demo room data', () => {
  const handles = ROOM_CAST.map((m) => m.handle);

  it('has unique handles and profiles that fit on chain, each with a usable link', () => {
    expect(new Set(handles).size).toBe(handles.length);
    for (const { handle, profile } of ROOM_CAST) {
      expect(() => M.handleBytes(handle)).not.toThrow();
      expect(profileProblems(profile)).toEqual([]);
      expect(decodeProfile(encodeProfile(profile))).toEqual(canonical(profile));
      expect(profileHref(profile.link)).toMatch(/^https:\/\//);
    }
  });

  it('seeds a match and a one-sided seal between cast members, and notes only between the matched pair', () => {
    const seeded = new Set(ROOM_SEEDS.map(([f, t]) => `${f}>${t}`));
    expect(seeded.size).toBe(ROOM_SEEDS.length);
    for (const [f, t] of ROOM_SEEDS) {
      expect(handles).toContain(f);
      expect(handles).toContain(t);
      expect(f).not.toBe(t);
    }
    const mutual = (f: string, t: string) => seeded.has(`${f}>${t}`) && seeded.has(`${t}>${f}`);
    expect(ROOM_SEEDS.some(([f, t]) => mutual(f, t))).toBe(true);
    expect(ROOM_SEEDS.some(([f, t]) => !mutual(f, t))).toBe(true);
    for (const { from, to, note } of ROOM_NOTES) {
      expect(mutual(from, to)).toBe(true); // leaveNote needs a match
      expect(noteProblems(note)).toEqual([]);
    }
  });

  it("derives the open room's admin secret as SHA-256 of its label", async () => {
    const expected = createHash('sha256').update(ROOM_LABEL, 'utf8').digest();
    const secret = await roomAdminSecret();
    expect(secret).toHaveLength(32);
    expect(M.toHex(secret)).toBe(expected.toString('hex'));
    expect(M.toHex(await roomAdminSecret())).toBe(M.toHex(secret));
  });
});
