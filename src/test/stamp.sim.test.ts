// Cleave: stamps. An opt-in, permanent record that one member of a match had a
// file with a given SHA-256, made for the pair. Each test runs the compiled
// contract (with the stamp circuit) in the simulator, the same way the app calls
// it. The privacy tests read the ledger and the transaction's public transcript.
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { ContractOperation, ContractState } from '@midnight-ntwrk/compact-runtime';
import { describe, expect, it } from 'vitest';
import { pureCircuits, type Ledger } from '../../contract/index.js';
import * as M from '../cleave.js';
import { noteLeft, pairNotes, sealNote, type Note } from '../note.js';
import {
  DIGEST_BYTES,
  STAMP_LABEL,
  STAMP_MARK,
  STAMP_MARK_HEX,
  digestFromHex,
  fileDigest,
  firstBlockWith,
  hasStampCircuit,
  isStampHex,
  isStampValue,
  isStamped,
  noteCounts,
  pairStamps,
  prepareStamp,
  stampArgs,
  stampIndexOf,
  stampKeyHex,
  stampLiveOn,
  stampProblem,
} from '../stamp.js';
import { assertNotInPublicState, collectPublicBytes, expectRejects, findInPublicState } from './sim.js';
import { act, assertScalarsHidden, newMember, publicSnapshot, setup, signal, signalState, sync, type CleaveSim, type Member } from './harness.js';

const enc = new TextEncoder();
const fileA = enc.encode('%PDF-1.4\nOffer letter for the Compact engineer role. Salary band B.\n%%EOF\n');
const fileB = enc.encode('%PDF-1.4\nA different file: the signed NDA.\n%%EOF\n');
const note: Note = { text: 'Sending the offer letter now.', contact: 't.me/acme' };

/** A seals for B and B seals back; A's client then records the match. */
async function matchPair(sim: CleaveSim, a: Member, b: Member): Promise<void> {
  await signal(sim, a, b);
  await signal(sim, b, a);
  await sync(sim, a);
  expect(M.isMutual(sim.ledger(), a.sk, b.pk)).toBe(true);
}

/** `from` stamps the file with `digest` for the pair it shares with `to`. */
const stamp = (sim: CleaveSim, from: Member, to: Member, digest: Uint8Array) =>
  act(sim, from, prepareStamp(from.ps, to.pk), 'stamp', ...stampArgs(digest));

const leaveNote = async (sim: CleaveSim, from: Member, to: Member, n: Note = note) =>
  act(sim, from, M.prepareNote(from.ps, to.pk), 'leaveNote', await sealNote(from.sk, to.pk, n));

/**
 * Every byte string in the last call's public transcript (what the transaction shows), as hex with
 * trailing zero bytes stripped: values are encoded little-endian, so a short field loses its zeros.
 */
function lastTranscript(sim: CleaveSim): string[] {
  const trace = (sim.lastContext as unknown as { callProofDataTrace?: { publicTranscript: unknown }[] } | undefined)?.callProofDataTrace;
  const t = trace?.at(-1)?.publicTranscript;
  if (t === undefined) throw new Error('no public transcript recorded for the last call');
  const out: string[] = [];
  const walk = (v: unknown): void => {
    if (v instanceof Uint8Array) out.push(M.toHex(v).replace(/(00)+$/, ''));
    else if (Array.isArray(v)) v.forEach(walk);
    else if (v !== null && typeof v === 'object') Object.values(v).forEach(walk);
  };
  walk(t);
  return out;
}
const stripHex = (u: Uint8Array) => M.toHex(u).replace(/(00)+$/, '');
/** Every 16-byte window of `u`, as hex, in both byte orders. */
const windows16 = (u: Uint8Array): string[] => {
  const out: string[] = [];
  for (const b of [u, u.slice().reverse()]) for (let i = 0; i + 16 <= b.length; i++) out.push(M.toHex(b.slice(i, i + 16)));
  return out;
};
const fieldBytesLE = (x: bigint): Uint8Array => Uint8Array.from({ length: 32 }, (_, i) => Number((x >> BigInt(8 * i)) & 0xffn));

const counts = (l: Ledger) => ({ members: l.memberCount, signals: l.signalCount, matches: l.matchCount });
const notesMap = (l: Ledger) => new Map([...l.notes].map(([k, v]) => [M.toHex(k), v.map(M.toHex).join('')]));

describe('stamp digests and the marker', () => {
  it('fileDigest is SHA-256 of the plaintext, and digestFromHex reads sha256sum output', async () => {
    const d = await fileDigest(enc.encode('abc'));
    expect(M.toHex(d)).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(d).toHaveLength(DIGEST_BYTES);
    expect(M.toHex(await fileDigest(fileA))).toBe(createHash('sha256').update(fileA).digest('hex'));
    // A Node Buffer that is a view into a larger pool hashes as its own bytes only.
    const pooled = Buffer.from(fileA);
    expect(M.toHex(await fileDigest(pooled))).toBe(createHash('sha256').update(fileA).digest('hex'));
    expect(M.toHex(digestFromHex(M.toHex(d)))).toBe(M.toHex(d));
    expect(() => digestFromHex('abc')).toThrow('64 hex');
  });

  it('the index binds every byte of the digest (it enters the hash as two field elements)', () => {
    const s = M.pairSecret(M.newIdentity().secretKey, M.newIdentity().publicKey);
    const author = M.newIdentity().publicKey;
    const d = crypto.getRandomValues(new Uint8Array(32));
    const base = M.toHex(stampIndexOf(s, author, d));
    const seen = new Set([base]);
    for (const pos of [0, 1, 15, 16, 30, 31]) {
      const x = d.slice();
      x[pos] = x[pos]! ^ 0x01;
      seen.add(M.toHex(stampIndexOf(s, author, x)));
    }
    expect(seen.size).toBe(7);
    // All-zero and all-0xff digests are fine too, and differ.
    expect(M.toHex(stampIndexOf(s, author, new Uint8Array(32)))).not.toBe(M.toHex(stampIndexOf(s, author, new Uint8Array(32).fill(255))));
    expect(() => stampIndexOf(s, author, new Uint8Array(31))).toThrow('32 bytes');
  });

  it('uses its own domain: a stamp index is never the note index, the match id or any other tag of the pair', () => {
    const a = M.newIdentity();
    const b = M.newIdentity();
    const s = M.pairSecret(a.secretKey, b.publicKey);
    const d = new Uint8Array(32);
    const idx = M.toHex(stampIndexOf(s, a.publicKey, d));
    const others = [
      pureCircuits.noteIndex(s, a.publicKey),
      pureCircuits.noteIndex(s, b.publicKey),
      pureCircuits.matchId(s),
      pureCircuits.profileKey(a.publicKey),
      pureCircuits.h2(8n, s, a.publicKey),
    ].map(M.toHex);
    expect(others).not.toContain(idx);
    // Both sides of the pair compute the same index for the same author and file.
    expect(M.toHex(stampIndexOf(b.secretKey, a.publicKey, a.publicKey, d))).toBe(idx);
    expect(M.toHex(stampIndexOf(a.secretKey, b.publicKey, a.publicKey, d))).toBe(idx);
    expect(stampKeyHex(b.secretKey, a.publicKey, a.publicKey, d)).toBe(idx);
  });

  it('the marker is recognisable: a fixed label then zeros, and no sealed note equals it', async () => {
    expect(STAMP_MARK).toHaveLength(8);
    expect(STAMP_MARK.every((c) => c.length === 32)).toBe(true);
    expect(new TextDecoder().decode(STAMP_MARK[0]!).replace(/\0+$/, '')).toBe(STAMP_LABEL);
    expect(STAMP_MARK.slice(1).every((c) => c.every((v) => v === 0))).toBe(true);
    expect(STAMP_MARK_HEX).toHaveLength(512);
    expect(hasStampCircuit()).toBe(true);
    expect(pureCircuits.stampMark().map(M.toHex).join('')).toBe(STAMP_MARK_HEX);
    expect(isStampValue(pureCircuits.stampMark())).toBe(true);
    expect(isStampHex(STAMP_MARK_HEX)).toBe(true);
    expect(isStampHex(STAMP_MARK_HEX.toUpperCase())).toBe(true);
    // The label alone is 15 bytes: it is the only non-zero cell of the marker.
    expect(stripHex(STAMP_MARK[0]!)).toHaveLength(2 * STAMP_LABEL.length);
    const a = M.newIdentity();
    const b = M.newIdentity();
    for (let i = 0; i < 5; i++) {
      const cells = await sealNote(a.secretKey, b.publicKey, note);
      expect(isStampValue(cells)).toBe(false);
      expect(isStampHex(cells.map(M.toHex).join(''))).toBe(false);
    }
    const nearly = STAMP_MARK.map((c) => c.slice());
    nearly[7]![31] = 1;
    expect(isStampValue(nearly)).toBe(false);
    expect(isStampValue(STAMP_MARK.slice(0, 7))).toBe(false);
  });
});

describe('stamp', () => {
  it('a matched member stamps a file; the other member checks it for that author and that file only', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await matchPair(sim, a, b);
    const dA = await fileDigest(fileA);
    const dB = await fileDigest(fileB);
    expect(stampProblem(sim.ledger(), a.sk, b.pk, dA)).toBeNull();

    await stamp(sim, a, b, dA);
    const l = sim.ledger();
    // B, holding the file, finds A's stamp of it.
    expect(isStamped(l, b.sk, a.pk, a.pk, dA)).toBe(true);
    expect(isStamped(l, a.sk, b.pk, a.pk, dA)).toBe(true);
    expect(pairStamps(l, b.sk, a.pk, dA)).toEqual({ mine: false, theirs: true });
    expect(pairStamps(l, a.sk, b.pk, dA)).toEqual({ mine: true, theirs: false });
    // Not for another file, and not attributed to B.
    expect(isStamped(l, b.sk, a.pk, a.pk, dB)).toBe(false);
    expect(isStamped(l, b.sk, a.pk, b.pk, dA)).toBe(false);
    // C, outside the pair, can't find it even holding the file.
    for (const author of [a, b]) {
      expect(isStamped(l, c.sk, a.pk, author.pk, dA)).toBe(false);
      expect(isStamped(l, c.sk, b.pk, author.pk, dA)).toBe(false);
    }
    expect(stampProblem(l, a.sk, b.pk, dA)).toBe('already-stamped');
    expect(stampProblem(l, b.sk, a.pk, dA)).toBeNull();
    expect(noteCounts(l)).toEqual({ notes: 0, stamps: 1 });
  });

  it('the other member cannot make a stamp that is attributed to the author', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await matchPair(sim, a, b);
    const d = await fileDigest(fileA);
    // B stamps the same file: it lands under B's name, never A's.
    await stamp(sim, b, a, d);
    let l = sim.ledger();
    expect(isStamped(l, a.sk, b.pk, b.pk, d)).toBe(true);
    expect(isStamped(l, a.sk, b.pk, a.pk, d)).toBe(false);
    // Whatever target B names, the author is B's own key: the index is H(8, skB·t, pkB, d).
    for (const t of [a.pk, b.pk, M.newIdentity().publicKey]) {
      await expectRejects(() => act(sim, b, prepareStamp(b.ps, t), 'stamp', ...stampArgs(d)), M.samePoint(t, a.pk) ? 'Already stamped' : 'Not a match');
    }
    // A note from B can't land on A's stamp index either: leaveNote writes H(6, s, pkB).
    await leaveNote(sim, b, a);
    l = sim.ledger();
    expect(isStamped(l, a.sk, b.pk, a.pk, d)).toBe(false);
    // A still can stamp it, which shows the slot was free.
    await stamp(sim, a, b, d);
    expect(isStamped(sim.ledger(), b.sk, a.pk, a.pk, d)).toBe(true);
  });

  it('refuses outside a match: one-sided sealer, unrelated member, outsider key', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    const d = await fileDigest(fileA);
    // Before any match.
    await expectRejects(() => stamp(sim, a, b, d), 'Not a match');
    await signal(sim, c, a); // C sealed for A; A never sealed back.
    await expectRejects(() => stamp(sim, c, a, d), 'Not a match');
    await expectRejects(() => stamp(sim, a, c, d), 'Not a match');
    await matchPair(sim, a, b);
    await expectRejects(() => stamp(sim, c, b, d), 'Not a match');
    await expectRejects(() => stamp(sim, newMember('x'), a, d), 'Not a match');
    expect(stampProblem(sim.ledger(), c.sk, a.pk, d)).toBe('not-matched');
    expect(noteCounts(sim.ledger())).toEqual({ notes: 0, stamps: 0 });
  });

  it('a member of a different match cannot stamp for either pair', async () => {
    const { sim, m } = await setup(['a', 'b', 'c', 'd']);
    const [a, b, c, d] = [m['a']!, m['b']!, m['c']!, m['d']!];
    await matchPair(sim, a, b);
    await matchPair(sim, c, d);
    const dig = await fileDigest(fileA);
    for (const [from, to] of [[c, a], [c, b], [d, a], [d, b], [a, c], [a, d], [b, c], [b, d]] as [Member, Member][]) {
      await expectRejects(() => stamp(sim, from, to, dig), 'Not a match');
    }
    await stamp(sim, c, d, dig);
    await stamp(sim, a, b, dig);
    expect(noteCounts(sim.ledger())).toEqual({ notes: 0, stamps: 2 });
  });

  it('refuses a second stamp of the same file by the same author; other files and the other side are separate', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await matchPair(sim, a, b);
    const dA = await fileDigest(fileA);
    const dB = await fileDigest(fileB);
    await stamp(sim, a, b, dA);
    const before = publicSnapshot(sim.ledger());
    await expectRejects(() => stamp(sim, a, b, dA), 'Already stamped');
    expect(publicSnapshot(sim.ledger())).toEqual(before); // the refused call changed nothing
    await stamp(sim, a, b, dB);
    await stamp(sim, b, a, dA);
    await expectRejects(() => stamp(sim, b, a, dA), 'Already stamped');
    expect(noteCounts(sim.ledger())).toEqual({ notes: 0, stamps: 3 });
  });

  it("changes no counter and leaves the pair's notes alone, before or after leaveNote", async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b] = [m['a']!, m['b']!];
    await matchPair(sim, a, b);
    const dA = await fileDigest(fileA);
    const dB = await fileDigest(fileB);
    const c0 = counts(sim.ledger());

    // Stamp first: no note appears, and leaveNote still works afterwards.
    await stamp(sim, a, b, dA);
    let l = sim.ledger();
    expect(counts(l)).toEqual(c0);
    expect(noteLeft(l, a.sk, b.pk)).toBe(false);
    expect(noteLeft(l, b.sk, a.pk)).toBe(false);
    expect(await pairNotes(l, a.sk, b.pk)).toEqual({});
    expect(await pairNotes(l, b.sk, a.pk)).toEqual({});
    await leaveNote(sim, a, b);
    expect(await pairNotes(sim.ledger(), b.sk, a.pk)).toEqual({ theirs: note });

    // Note first, then a stamp: the note is untouched and still opens.
    const noteB: Note = { text: 'Got it, signing tonight.', contact: 'b@example.com' };
    await leaveNote(sim, b, a, noteB);
    const notesBefore = notesMap(sim.ledger());
    await stamp(sim, b, a, dB);
    l = sim.ledger();
    expect(counts(l)).toEqual(c0);
    const notesAfter = notesMap(l);
    for (const [k, v] of notesBefore) expect(notesAfter.get(k)).toBe(v);
    expect(notesAfter.size).toBe(notesBefore.size + 1);
    expect(noteLeft(l, a.sk, b.pk)).toBe(true);
    expect(noteLeft(l, b.sk, a.pk)).toBe(true);
    expect(await pairNotes(l, a.sk, b.pk)).toEqual({ mine: note, theirs: noteB });
    expect(await pairNotes(l, b.sk, a.pk)).toEqual({ mine: noteB, theirs: note });
    expect(noteCounts(l)).toEqual({ notes: 2, stamps: 2 });
  });

  it('a stamp touches only the notes map: one new key, holding the marker', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    await matchPair(sim, a, b);
    const d = await fileDigest(fileA);
    const before = publicSnapshot(sim.ledger());
    const notesBefore = notesMap(sim.ledger());
    await stamp(sim, a, b, d);
    const l = sim.ledger();
    const after = publicSnapshot(l);
    const isNotes = (line: string) => line.startsWith('notes[');
    expect(after.filter((x) => !isNotes(x))).toEqual(before.filter((x) => !isNotes(x)));
    const added = [...notesMap(l)].filter(([k]) => !notesBefore.has(k));
    expect(added).toEqual([[M.toHex(stampIndexOf(a.sk, b.pk, a.pk, d)), STAMP_MARK_HEX]]);
    expect(isStampValue(l.notes.lookup(stampIndexOf(a.sk, b.pk, a.pk, d)))).toBe(true);
  });
});

describe('stamp privacy', () => {
  it('posts neither the digest nor either key, and two pairs stamping the same file are unlinkable', async () => {
    const { sim, m } = await setup(['a', 'b', 'c', 'd']);
    const [a, b, c, d] = [m['a']!, m['b']!, m['c']!, m['d']!];
    await matchPair(sim, a, b);
    await matchPair(sim, c, d);
    const same = await fileDigest(fileA);
    const other = await fileDigest(fileB);

    const keysBefore = new Set(notesMap(sim.ledger()).keys());
    await stamp(sim, a, b, same);
    await stamp(sim, c, d, same);
    await stamp(sim, d, c, other);
    const l = sim.ledger();
    const added = [...notesMap(l)].filter(([k]) => !keysBefore.has(k));
    expect(added).toHaveLength(3);
    // The map iterates in its own order, so name the entries by recomputing their indices.
    const ab = stampKeyHex(a.sk, b.pk, a.pk, same);
    const cd = stampKeyHex(c.sk, d.pk, c.pk, same);
    const dc = stampKeyHex(d.sk, c.pk, d.pk, other);
    expect(new Set(added.map(([k]) => k))).toEqual(new Set([ab, cd, dc]));
    // Same file, two pairs: different indices; every value is the one fixed marker, whatever the file,
    // so the values carry nothing about the file, its author or the pair.
    expect(new Set([ab, cd, dc]).size).toBe(3);
    expect(added.every(([, v]) => v === STAMP_MARK_HEX)).toBe(true);
    // The two same-file stamps share no 8-byte run at all in their indices.
    const runs = (h: string) => new Set(Array.from({ length: h.length / 2 - 7 }, (_, i) => h.slice(i * 2, i * 2 + 16)));
    const shared = [...runs(ab)].filter((r) => runs(cd).has(r));
    expect(shared).toEqual([]);

    // The digest is nowhere in public state, in either half; nor is any digest-only hash of it.
    assertNotInPublicState(l, { digest: same, otherDigest: other, digestHead: same.slice(0, 16), digestTail: same.slice(16) });
    expect(findInPublicState(l, createHash('sha256').update(same).digest())).toBeNull();
    // No public key of either pair appears in the notes map (keys, values or any substring).
    const notes = collectPublicBytes(l.notes).map(({ bytes }) => M.toHex(bytes));
    for (const x of [a, b, c, d]) {
      for (const coord of [x.pk.x, x.pk.y]) {
        const be = coord.toString(16).padStart(64, '0');
        const le = be.match(/../g)!.reverse().join('');
        expect(notes.some((h) => h.includes(be) || h.includes(le))).toBe(false);
      }
    }
    // Nor any secret scalar, anywhere in the seal state.
    assertScalarsHidden(signalState(l), { a: a.sk, b: b.sk, c: c.sk, d: d.sk });
    // An outsider holding the file, guessing the stamp's place from its own key or the authors'
    // public keys alone, finds nothing.
    const x = newMember('x');
    const guesses = [
      stampIndexOf(x.sk, a.pk, a.pk, same),
      stampIndexOf(x.sk, b.pk, a.pk, same),
      stampIndexOf(a.pk, a.pk, same),
      stampIndexOf(b.pk, a.pk, same),
      stampIndexOf(M.publicKey(1n), a.pk, same),
    ].map(M.toHex);
    for (const g of guesses) expect(notesMap(l).has(g)).toBe(false);
  });
});

describe('stamp transaction transcript', () => {
  it("shows exactly the pair's match id, the stamp index and the marker: no digest, key, profile or nullifier", async () => {
    const { sim, m } = await setup(['a', 'b', 'c', 'd']);
    const [a, b, c, d] = [m['a']!, m['b']!, m['c']!, m['d']!];
    await matchPair(sim, a, b);
    await matchPair(sim, c, d);
    const f1 = await fileDigest(fileA);
    const f2 = await fileDigest(fileB);
    const label = stripHex(STAMP_MARK[0]!);
    const runs: [Member, Member, Uint8Array][] = [[a, b, f1], [b, a, f2], [a, b, f2], [c, d, f1]];
    const indices = new Set<string>();
    for (const [from, to, dig] of runs) {
      await stamp(sim, from, to, dig);
      const blobs = lastTranscript(sim);
      const s = M.pairSecret(from.sk, to.pk);
      const matchId = stripHex(pureCircuits.matchId(s));
      const index = stripHex(stampIndexOf(s, from.pk, dig));
      indices.add(index);
      // What is public, all of it: every byte string of 12 bytes or more is one of these three.
      expect(new Set(blobs.filter((h) => h.length >= 24))).toEqual(new Set([matchId, index, label]));
      // The match id is the one confirm put on the ledger: a stamp is visibly tied to its match.
      expect([...sim.ledger().matches].map(stripHex)).toContain(matchId);
      // What is not: any 16 bytes of either digest, either member's key coordinates, their profile
      // keys, their pair nullifiers or note indices, and the pair secret.
      const secrets = [
        ...windows16(f1),
        ...windows16(f2),
        ...[from, to].flatMap((x) => [x.pk.x, x.pk.y].flatMap((v) => windows16(fieldBytesLE(v)))),
        ...[s.x, s.y].flatMap((v) => windows16(fieldBytesLE(v))),
        ...[
          pureCircuits.profileKey(from.pk),
          pureCircuits.profileKey(to.pk),
          pureCircuits.pairNullifier(from.sk, to.pk),
          pureCircuits.pairNullifier(to.sk, from.pk),
          pureCircuits.noteIndex(s, from.pk),
          pureCircuits.noteIndex(s, to.pk),
        ].flatMap(windows16),
      ];
      for (const blob of blobs) for (const w of secrets) expect(blob.includes(w), `transcript holds ${w}`).toBe(false);
    }
    // Four stamps, four different indices; the same match id for the three stamps of A and B.
    expect(indices.size).toBe(4);
  });

  it('stampLiveOn reads the deployed contract: a slot without a key is not live', () => {
    const cs = new ContractState();
    expect(stampLiveOn(cs)).toBe(false);
    // The slot exists (as in a build's initial state) but holds no verifier key yet.
    cs.setOperation('stamp', new ContractOperation());
    expect(cs.operation('stamp')).toBeDefined();
    expect(stampLiveOn(cs)).toBe(false);
    expect(stampLiveOn({ operation: () => undefined })).toBe(false);
    expect(stampLiveOn({ operation: (n) => (n === 'leaveNote' ? { verifierKey: new Uint8Array([1]) } : undefined) })).toBe(false);
    expect(stampLiveOn({ operation: (n) => (n === 'stamp' ? { verifierKey: new Uint8Array([1]) } : undefined) })).toBe(true);
  });
});

describe('when a stamp landed', () => {
  it('firstBlockWith finds the first block that holds the entry, by binary search', async () => {
    const idx = crypto.getRandomValues(new Uint8Array(32));
    const landed = 287_431;
    let reads = 0;
    const readAt = async (h: number) => {
      reads++;
      return { notes: { member: (k: Uint8Array) => h >= landed && M.bytesEqual(k, idx) } } as unknown as Pick<Ledger, 'notes'>;
    };
    expect(await firstBlockWith(readAt, idx, 287_005, 300_000)).toBe(landed);
    expect(reads).toBeLessThan(20);
    expect(await firstBlockWith(readAt, idx, 287_005, landed - 1)).toBeUndefined();
    expect(await firstBlockWith(readAt, idx, landed, landed)).toBe(landed);
  });
});
