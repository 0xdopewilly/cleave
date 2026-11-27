// Cleave: what public state does not show. A busy room (a match, one-sided
// seals, a bystander, notes, a profile change) is searched for every secret the
// members hold, and for anything a member could compute about someone who sealed
// for them without sealing back.
// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest';
import { maxField, type JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../../contract/index.js';
import * as M from '../cleave.js';
import { encodeProfile, profileKey } from '../profile.js';
import { NOTE_BYTES, pairNotes, sealNote, type Note } from '../note.js';
import { collectPublicBytes, findInPublicState } from './sim.js';
import {
  act,
  ADMIN_SECRET,
  allPublicHex,
  assertScalarsHidden,
  setup,
  signal,
  syncAll,
  viewerGuesses,
  type CleaveSim,
  type Member,
} from './harness.js';

const noteA: Note = { text: 'Loved your talk on rollups.', contact: 'tg: quietfox' };
const noteB: Note = {
  text: 'Same here. I have a draft spec for a private payroll and want a second pair of eyes on the circuit layout before we ship it to the auditors.',
  contact: 'signal: +1 555 0100',
};

interface Busy {
  sim: CleaveSim;
  ms: Member[];
  sealed: (from: Member, to: Member) => boolean;
}

/** a ⇄ b match and leave notes; c → a, d → b and a → d are one-sided; e only watches; c edits a profile. */
async function busyRoom(): Promise<Busy> {
  const { sim, m } = await setup(['a', 'b', 'c', 'd', 'e']);
  const [a, b, c, d] = [m['a']!, m['b']!, m['c']!, m['d']!];
  const edges: [Member, Member][] = [[a, b], [c, a], [d, b], [b, a], [a, d]];
  for (const [from, to] of edges) await signal(sim, from, to);
  const ms = Object.values(m);
  await syncAll(sim, ms);
  await act(sim, a, M.prepareNote(a.ps, b.pk), 'leaveNote', await sealNote(a.sk, b.pk, noteA));
  await act(sim, b, M.prepareNote(b.ps, a.pk), 'leaveNote', await sealNote(b.sk, a.pk, noteB));
  await act(sim, c, c.ps, 'setProfile', encodeProfile({ headline: 'Open to co-founding', about: '', link: '', openTo: ['cofound'] }));
  const set = new Set(edges.map(([f, t]) => `${f.name}>${t.name}`));
  return { sim, ms, sealed: (f, t) => set.has(`${f.name}>${t.name}`) };
}

const enc = new TextEncoder();

/** Every public byte string, plus each stored note as one 256-byte string so text split across cells is still found. */
function publicBlobs(l: Ledger): string[] {
  return [
    ...collectPublicBytes(l).map(({ bytes }) => M.toHex(bytes)),
    ...[...l.notes].map(([, cells]) => cells.map(M.toHex).join('')),
  ];
}

/** Ledger sizes that a seal or an answer can change. */
const shape = (l: Ledger) => ({
  inbox: l.inbox.size(),
  spent: l.spent.size(),
  responses: l.responses.size(),
  matches: l.matches.size(),
  notes: l.notes.size(),
  signalCount: l.signalCount,
});

async function delta(sim: CleaveSim, fn: () => Promise<unknown>): Promise<Record<string, bigint>> {
  const before = shape(sim.ledger());
  await fn();
  const after = shape(sim.ledger());
  return Object.fromEntries(Object.entries(after).map(([k, v]) => [k, v - before[k as keyof typeof before]]));
}

const leBigint = (b: Uint8Array): bigint => b.reduceRight((acc, v) => (acc << 8n) | BigInt(v), 0n);

describe('a busy room', () => {
  let room: Busy;
  beforeAll(async () => {
    room = await busyRoom();
  }, 60_000);

  it('holds no secret key, ephemeral, shared point, admin secret or note text anywhere in public state', () => {
    const { sim, ms } = room;
    const l = sim.ledger();
    const secrets: Record<string, bigint> = {};
    for (const x of ms) {
      secrets[`${x.name} secret key`] = x.sk;
      x.ps.outgoing.forEach((sig, i) => {
        const p = pureCircuits.dh(sig.target, sig.ephemeral); // e·pkT, the envelope's shared point
        secrets[`${x.name} ephemeral ${i}`] = sig.ephemeral;
        secrets[`${x.name} envelope point ${i} x`] = p.x;
        secrets[`${x.name} envelope point ${i} y`] = p.y;
      });
      for (const y of ms) {
        if (x.name >= y.name) continue;
        const s = M.pairSecret(x.sk, y.pk);
        secrets[`s(${x.name},${y.name}) x`] = s.x;
        secrets[`s(${x.name},${y.name}) y`] = s.y;
      }
    }
    expect(Object.keys(secrets).length).toBeGreaterThan(20);
    assertScalarsHidden(l, secrets);
    expect(findInPublicState(l, ADMIN_SECRET)).toBeNull();

    const blobs = publicBlobs(l);
    for (const field of [noteA.text, noteA.contact, noteB.text, noteB.contact]) {
      const b = enc.encode(field);
      for (let i = 0; i + 6 <= b.length; i++) {
        const w = M.toHex(b.slice(i, i + 6));
        expect(blobs.some((h) => h.includes(w)), `"${field}" leaked`).toBe(false);
      }
    }
  });

  it('shows nobody a trace of a seal they did not return', () => {
    const { sim, ms, sealed } = room;
    const l = sim.ledger();
    const pub = allPublicHex(l);
    let checked = 0;
    for (const viewer of ms) {
      const inbox = M.myInbox(l, viewer.sk);
      for (const candidate of ms) {
        if (viewer === candidate || sealed(viewer, candidate)) continue;
        for (const g of viewerGuesses(l, viewer, candidate, inbox)) expect(pub.has(g)).toBe(false);
        expect(M.isMatched(l, viewer.sk, candidate.pk)).toBe(false);
        checked++;
      }
    }
    expect(checked).toBe(15); // 20 ordered pairs minus the 5 seals
  });

  it('does show the matched pair their own match, so the checks above can fail', () => {
    const { sim, ms } = room;
    const [a, b] = ms as [Member, Member];
    const l = sim.ledger();
    const pub = allPublicHex(l);
    expect(viewerGuesses(l, b, a).some((g) => pub.has(g))).toBe(true);
    expect(M.isMutual(l, a.sk, b.pk) && M.isMutual(l, b.sk, a.pk)).toBe(true);
    expect(() => assertScalarsHidden(l, { 'a profile byte string': leBigint(l.profiles.lookup(profileKey(a.pk))[0]!) })).toThrow(
      'a profile byte string leaked into public state at profiles',
    );
  });

  it('posts envelopes that are fresh points, and each member finds exactly the seals made for them', () => {
    const { sim, ms, sealed } = room;
    const l = sim.ledger();
    const envelopes = [...l.inbox].map(([, e]) => M.pointKey(e));
    expect(new Set(envelopes).size).toBe(envelopes.length);
    for (const x of ms) expect(envelopes).not.toContain(M.pointKey(x.pk));

    const found = ms.flatMap((x) => M.myInbox(l, x.sk).map((entry) => M.toHex(entry.tag)));
    expect(new Set(found).size).toBe(found.length); // no envelope opens for two members
    expect(found.length).toBe(envelopes.length); // and every envelope opens for someone
    for (const x of ms) expect(M.admirerCount(l, x.sk)).toBe(ms.filter((y) => sealed(y, x)).length);
  });

  it('stores notes at a fixed size that only the pair can find and read', async () => {
    const { sim, ms } = room;
    const [a, b, c, , e] = ms as [Member, Member, Member, Member, Member];
    const l = sim.ledger();
    expect(enc.encode(noteB.text).length).toBeGreaterThan(enc.encode(noteA.text).length * 4);
    for (const [, cells] of l.notes) {
      expect(cells).toHaveLength(8);
      expect(cells.reduce((n, cell) => n + cell.length, 0)).toBe(NOTE_BYTES);
    }
    expect(await pairNotes(l, a.sk, b.pk)).toEqual({ mine: noteA, theirs: noteB });
    for (const outsider of [c, e]) {
      for (const author of [a, b]) {
        for (const other of [a, b]) {
          expect(l.notes.member(pureCircuits.noteIndex(M.pairSecret(outsider.sk, other.pk), author.pk))).toBe(false);
        }
      }
      expect(await pairNotes(l, outsider.sk, a.pk)).toEqual({});
      expect(await pairNotes(l, outsider.sk, b.pk)).toEqual({});
    }
  });
});

describe('seals and answers look alike', () => {
  it('every seal changes public state the same way, whether it answers 0, 3 or 4 real envelopes', async () => {
    const { sim, m } = await setup(['a', 'b', 'c', 'd', 'f', 'g']);
    const [a, b, c, d, f, g] = [m['a']!, m['b']!, m['c']!, m['d']!, m['f']!, m['g']!];
    const seal = { inbox: 1n, spent: 2n, responses: 4n, matches: 0n, notes: 0n, signalCount: 1n };

    for (const x of [g, b, c]) expect(await delta(sim, () => signal(sim, x, a))).toEqual(seal); // 0 real each
    expect(M.unanswered(sim.ledger(), a.sk, d.pk)).toHaveLength(3);
    expect(await delta(sim, () => signal(sim, a, d))).toEqual(seal); // 3 real + 1 padding
    for (const x of [b, c, g]) expect(await delta(sim, () => signal(sim, x, d))).toEqual(seal);
    expect(M.unanswered(sim.ledger(), d.sk, f.pk)).toHaveLength(4);
    expect(await delta(sim, () => signal(sim, d, f))).toEqual(seal); // 4 real

    // A later answer looks the same with one real envelope as with four.
    await signal(sim, f, a);
    const respond = await delta(sim, () => act(sim, a, M.prepareRespond(a.ps, sim.ledger(), a.ps.outgoing[0]!), 'respond'));
    expect(respond).toEqual({ inbox: 0n, spent: 0n, responses: 4n, matches: 0n, notes: 0n, signalCount: 0n });
  });

  it('padding answers have the same form as real ones, and an admirer cannot see that their envelope was answered', async () => {
    const { sim, m } = await setup(['a', 'b', 'x', 'y']);
    const [a, b, x, y] = [m['a']!, m['b']!, m['x']!, m['y']!];
    await signal(sim, x, a);
    await signal(sim, y, a);
    const before = new Set([...sim.ledger().responses].map(M.toHex));
    await signal(sim, a, b); // answers x's and y's envelopes, in the a–b channel, plus 2 padding
    const l = sim.ledger();
    const fresh = [...l.responses].filter((r) => !before.has(M.toHex(r)));
    expect(fresh).toHaveLength(4);

    const s = M.pairSecret(a.sk, b.pk);
    const real = new Set(M.myInbox(l, a.sk).map(({ ephemeral }) => M.toHex(M.answerTag(ephemeral, a.sk, s))));
    expect(fresh.filter((r) => real.has(M.toHex(r)))).toHaveLength(2);
    // Real or padding, each answer is 32 bytes holding a field element: nothing marks padding.
    for (const r of fresh) {
      expect(r).toHaveLength(32);
      expect(leBigint(r) <= maxField()).toBe(true);
    }

    // x and y each know their own envelope, but the answer to it is keyed to a–b, so they can't see it.
    for (const admirer of [x, y]) {
      const sig = admirer.ps.outgoing[0]!;
      expect(M.canConfirm(l, admirer.sk, sig)).toBe(false);
      const e: JubjubPoint = M.publicKey(sig.ephemeral);
      const theirChannel = M.pairSecret(admirer.sk, a.pk);
      expect(l.responses.member(pureCircuits.responseTag(e, pureCircuits.dh(a.pk, sig.ephemeral), theirChannel))).toBe(false);
    }
  });
});

// The limit the contract header and THREAT-MODEL.md state: one-sided interest
// stays hidden from a target acting alone, not from a target working with
// someone else who sealed for the same person (or with a second key of their
// own). This test shows the limit is real, so the docs don't claim more.
describe('known limits', () => {
  it('a target working with another admirer of the same person can tell that person sealed for them', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, c, a); // C, the helper, seals for A
    await signal(sim, a, b); // A seals for B, and in doing so answers C's envelope in the A–B channel
    const l = sim.ledger();

    // B alone finds nothing that names A.
    const pub = allPublicHex(l);
    for (const g of viewerGuesses(l, b, a)) expect(pub.has(g)).toBe(false);

    // With C's ephemeral, B can compute A's answer to C's envelope in the A–B channel, and find it.
    const eC = c.ps.outgoing[0]!.ephemeral;
    const probe = pureCircuits.responseTag(M.publicKey(eC), pureCircuits.dh(a.pk, eC), M.pairSecret(b.sk, a.pk));
    expect(l.responses.member(probe)).toBe(true);
  });
});
