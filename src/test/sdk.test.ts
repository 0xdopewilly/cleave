// Cleave: SDK units (src/cleave.ts). They run the SDK against small in-memory
// ledgers built from the contract's own pure circuits, so they need no simulator.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { emptyPrivateState, pureCircuits, type CleavePrivateState, type Ledger, type OutgoingSignal } from '../../contract/index.js';
import * as M from '../cleave.js';

interface Parts {
  directory?: [Uint8Array, JubjubPoint][];
  inbox?: [Uint8Array, JubjubPoint][];
  spent?: Uint8Array[];
  responses?: Uint8Array[];
  matches?: Uint8Array[];
}

const hexSet = (xs: Uint8Array[] = []) => {
  const s = new Set(xs.map(M.toHex));
  return { member: (b: Uint8Array) => s.has(M.toHex(b)), size: () => BigInt(s.size), [Symbol.iterator]: () => xs[Symbol.iterator]() };
};
const hexMap = <V>(es: [Uint8Array, V][] = []) => {
  const m = new Map(es.map(([k, v]) => [M.toHex(k), v]));
  return {
    member: (k: Uint8Array) => m.has(M.toHex(k)),
    lookup: (k: Uint8Array) => m.get(M.toHex(k))!,
    size: () => BigInt(m.size),
    [Symbol.iterator]: () => es[Symbol.iterator](),
  };
};

/** The parts of the ledger the SDK reads, as plain in-memory sets and maps. */
const fakeLedger = (p: Parts): Ledger =>
  ({
    directory: hexMap(p.directory),
    inbox: hexMap(p.inbox),
    spent: hexSet(p.spent),
    responses: hexSet(p.responses),
    matches: hexSet(p.matches),
  }) as unknown as Ledger;

const id = () => {
  const { secretKey: sk, publicKey: pk } = M.newIdentity();
  return { sk, pk };
};
type Id = ReturnType<typeof id>;

/** The inbox entry a seal with ephemeral `e` posts for `to`. */
const envelope = (e: bigint, to: JubjubPoint): [Uint8Array, JubjubPoint] => [
  pureCircuits.inboxTag(pureCircuits.dh(to, e)),
  M.publicKey(e),
];
/** The answer `who` posts to envelope `x`, in the channel `who` shares with `other`. */
const answer = (who: Id, x: JubjubPoint, other: JubjubPoint) => M.answerTag(x, who.sk, M.pairSecret(who.sk, other));
const slots = (sk: bigint, idx: number[]) => idx.map((i) => pureCircuits.slotNullifier(sk, BigInt(i)));
const sigTo = (t: Id, slot = 0): OutgoingSignal => ({ target: t.pk, ephemeral: M.randomScalar(), slot });
const stateOf = (me: Id, outgoing: OutgoingSignal[] = []): CleavePrivateState => ({ ...emptyPrivateState(), secretKey: me.sk, outgoing });
/** What landed seals leave in `spent`: a slot nullifier and a pair nullifier each. */
const landed = (me: Id, sigs: OutgoingSignal[]) => sigs.flatMap((s) => [pureCircuits.slotNullifier(me.sk, BigInt(s.slot)), pureCircuits.pairNullifier(me.sk, s.target)]);

describe('handles', () => {
  it('accepts 1 to 32 UTF-8 bytes, zero-pads to 32, and reads back the same string', () => {
    for (const h of ['a', 'alice', 'x'.repeat(32), 'é'.repeat(16), '🦊'.repeat(8), '名前']) {
      const b = M.handleBytes(h);
      expect(b).toHaveLength(32);
      expect(M.handleString(b)).toBe(h);
    }
    expect([...M.handleBytes('ab')]).toEqual([97, 98, ...new Array(30).fill(0)]);
  });

  it('refuses empty handles and handles over 32 bytes, counting bytes, not characters', () => {
    for (const h of ['', 'x'.repeat(33), 'é'.repeat(17), '🦊'.repeat(9)]) {
      expect(() => M.handleBytes(h)).toThrow(/Handle must be 1.32 bytes/);
    }
  });

  it('lists the directory with readable handles', () => {
    const a = id();
    const l = fakeLedger({ directory: [[M.handleBytes('alice'), a.pk]] });
    expect(M.directory(l)).toEqual([{ handle: 'alice', publicKey: a.pk }]);
  });
});

describe('keys', () => {
  it('draws secret scalars in [1, order) that do not repeat', () => {
    const xs = Array.from({ length: 200 }, () => M.randomScalar());
    for (const x of xs) expect(x > 0n && x < M.JUBJUB_ORDER).toBe(true);
    expect(new Set(xs).size).toBe(xs.length);
  });

  it('gives both sides of a pair the same shared point, and a third party a different one', () => {
    const [a, b, c] = [id(), id(), id()];
    expect(M.samePoint(M.pairSecret(a.sk, b.pk), M.pairSecret(b.sk, a.pk))).toBe(true);
    expect(M.samePoint(M.pairSecret(c.sk, b.pk), M.pairSecret(a.sk, b.pk))).toBe(false);
    expect(M.pointKey(a.pk)).not.toBe(M.pointKey(b.pk));
  });
});

describe('slots', () => {
  it('starts with slot 0 free and 8 left', () => {
    const me = id();
    const l = fakeLedger({});
    expect(M.nextFreeSlot(l, me.sk)).toBe(0);
    expect(M.slotsLeft(l, me.sk)).toBe(M.SLOTS);
  });

  it("picks the lowest unused slot, counts every unused one, and ignores other members' slots", () => {
    const [me, other] = [id(), id()];
    expect(M.nextFreeSlot(fakeLedger({ spent: slots(me.sk, [0, 1]) }), me.sk)).toBe(2);
    const holes = fakeLedger({ spent: [...slots(me.sk, [0, 3, 5]), ...slots(other.sk, [1, 2, 4, 6, 7])] });
    expect(M.nextFreeSlot(holes, me.sk)).toBe(1);
    expect(M.slotsLeft(holes, me.sk)).toBe(5);
    expect(M.slotsLeft(holes, other.sk)).toBe(3);
  });

  it('reports no slot once all 8 are used, and prepareSignal refuses', () => {
    const [me, t] = [id(), id()];
    const l = fakeLedger({ spent: slots(me.sk, [0, 1, 2, 3, 4, 5, 6, 7]) });
    expect(M.nextFreeSlot(l, me.sk)).toBeUndefined();
    expect(M.slotsLeft(l, me.sk)).toBe(0);
    expect(() => M.prepareSignal(stateOf(me), l, t.pk)).toThrow('No signal slots left');
  });
});

describe('padIncoming', () => {
  it('pads to exactly 4 with fresh points, keeping the real ones first and in order', () => {
    for (let n = 0; n <= M.INCOMING; n++) {
      const real = Array.from({ length: n }, () => id().pk);
      const out = M.padIncoming(real);
      expect(out).toHaveLength(M.INCOMING);
      expect(out.slice(0, n)).toEqual(real);
      expect(new Set(out.map(M.pointKey)).size).toBe(M.INCOMING);
      // Padding points are real curve points: scaling by 1 gives them back.
      for (const p of out) expect(M.samePoint(pureCircuits.dh(p, 1n), p)).toBe(true);
    }
    expect(M.padIncoming([]).map(M.pointKey)).not.toEqual(M.padIncoming([]).map(M.pointKey));
  });

  it('refuses more than 4 points', () => {
    expect(() => M.padIncoming(Array.from({ length: 5 }, () => id().pk))).toThrow('At most 4 entries per call');
  });
});

describe('inbox', () => {
  it('finds only the envelopes addressed to this member', () => {
    const [me, other] = [id(), id()];
    const mine = [M.randomScalar(), M.randomScalar()];
    const l = fakeLedger({
      inbox: [envelope(mine[0]!, me.pk), envelope(M.randomScalar(), other.pk), envelope(mine[1]!, me.pk), envelope(M.randomScalar(), other.pk)],
    });
    expect(M.myInbox(l, me.sk).map((x) => M.pointKey(x.ephemeral))).toEqual(mine.map((e) => M.pointKey(M.publicKey(e))));
    expect(M.admirerCount(l, me.sk)).toBe(2);
    expect(M.admirerCount(l, other.sk)).toBe(2);
    expect(M.admirerCount(l, id().sk)).toBe(0);
  });
});

describe('canConfirm and isMutual', () => {
  const [a, b, c] = [id(), id(), id()];
  const sig = sigTo(b);
  const E = M.publicKey(sig.ephemeral);
  const s = M.pairSecret(a.sk, b.pk);
  const real = answer(b, E, a.pk); // what B posts by sealing back

  it("is true once the target's answer to this envelope is on chain, and false once matched", () => {
    expect(M.canConfirm(fakeLedger({}), a.sk, sig)).toBe(false);
    expect(M.canConfirm(fakeLedger({ responses: [real] }), a.sk, sig)).toBe(true);
    expect(M.canConfirm(fakeLedger({ responses: [real], matches: [pureCircuits.matchId(s)] }), a.sk, sig)).toBe(false);
  });

  it('ignores answers to another envelope, from another key, or in the v1 form', () => {
    const wrong = [
      answer(b, M.publicKey(M.randomScalar()), a.pk), // B answered some other envelope
      M.answerTag(E, a.sk, s), // A answering its own envelope
      answer(c, E, a.pk), // C answering in the A–C channel
      pureCircuits.h2(2n, pureCircuits.dh(b.pk, sig.ephemeral), s), // v1: H(2, e·pkB, s)
    ];
    for (const r of wrong) expect(M.canConfirm(fakeLedger({ responses: [r] }), a.sk, sig)).toBe(false);
  });

  it('treats a match id without our own seal as not mutual (defence against a forged v1 match)', () => {
    const matched = fakeLedger({ matches: [pureCircuits.matchId(s)] });
    expect(M.isMatched(matched, b.sk, a.pk)).toBe(true);
    expect(M.isMutual(matched, b.sk, a.pk)).toBe(false);
    const sealed = fakeLedger({ matches: [pureCircuits.matchId(s)], spent: [pureCircuits.pairNullifier(b.sk, a.pk)] });
    expect(M.isMutual(sealed, b.sk, a.pk)).toBe(true);
    expect(M.alreadySignalled(sealed, b.sk, a.pk)).toBe(true);
    expect(M.alreadySignalled(sealed, a.sk, b.pk)).toBe(false);
  });
});

describe('pendingActions', () => {
  // me sealed for x (matched), y (answered), z (two envelopes to answer) and w (all answered).
  const [me, x, y, z, w] = [id(), id(), id(), id(), id()];
  const [sx, sy, sz, sw] = [sigTo(x, 0), sigTo(y, 1), sigTo(z, 2), sigTo(w, 3)];
  const inMine = [M.publicKey(M.randomScalar()), M.publicKey(M.randomScalar())];
  const inboxFor = (e: JubjubPoint) => [pureCircuits.inboxTag(pureCircuits.dh(e, me.sk)), e] as [Uint8Array, JubjubPoint];
  const l = fakeLedger({
    inbox: inMine.map(inboxFor),
    spent: landed(me, [sx, sy, sz, sw]),
    responses: [
      answer(y, M.publicKey(sy.ephemeral), me.pk),
      ...inMine.map((e) => answer(me, e, w.pk)),
    ],
    matches: [pureCircuits.matchId(M.pairSecret(me.sk, x.pk))],
  });

  it('skips matched seals, puts confirm before respond for the same seal, and follows the order seals were made', () => {
    expect(M.pendingActions(l, stateOf(me, [sx, sy, sz, sw]))).toEqual([
      { kind: 'confirm', sig: sy },
      { kind: 'respond', sig: sz, count: 2 },
    ]);
    expect(M.pendingActions(l, stateOf(me, [sw, sz, sx, sy]))).toEqual([
      { kind: 'respond', sig: sz, count: 2 },
      { kind: 'confirm', sig: sy },
    ]);
    // With no records (and an empty directory to recover from) there is nothing to do.
    expect(M.pendingActions(l, stateOf(me, []))).toEqual([]);
  });

  it('skips seals on record that never landed: respond and confirm both need the pair nullifier', () => {
    const notYet = fakeLedger({ inbox: inMine.map(inboxFor), responses: [answer(y, M.publicKey(sy.ephemeral), me.pk)] });
    expect(M.pendingActions(notYet, stateOf(me, [sy, sz]))).toEqual([]);
  });

  it('counts every unanswered envelope, while one respond answers at most 4', () => {
    const six = Array.from({ length: 6 }, () => M.publicKey(M.randomScalar()));
    const before = fakeLedger({ inbox: six.map(inboxFor), spent: landed(me, [sz]) });
    const ps = stateOf(me, [sz]);
    expect(M.pendingActions(before, ps)).toEqual([{ kind: 'respond', sig: sz, count: 6 }]);
    const call = M.prepareRespond(ps, before, sz).call!;
    expect(call.incoming).toEqual(six.slice(0, 4));
    expect([call.target, call.ephemeral, call.slot]).toEqual([sz.target, sz.ephemeral, sz.slot]);
    const after = fakeLedger({ inbox: six.map(inboxFor), spent: landed(me, [sz]), responses: call.incoming.map((e) => answer(me, e, z.pk)) });
    expect(M.pendingActions(after, ps)).toEqual([{ kind: 'respond', sig: sz, count: 2 }]);
  });
});

describe('prepare', () => {
  it('prepareSignal uses the next free slot and the derived ephemeral, answers waiting envelopes, and records the seal', () => {
    const [me, t] = [id(), id()];
    const waiting = Array.from({ length: 2 }, () => M.publicKey(M.randomScalar()));
    const l = fakeLedger({
      spent: slots(me.sk, [0]),
      inbox: waiting.map((e) => [pureCircuits.inboxTag(pureCircuits.dh(e, me.sk)), e] as [Uint8Array, JubjubPoint]),
    });
    const ps = stateOf(me);
    const next = M.prepareSignal(ps, l, t.pk);
    const call = next.call!;
    expect(call.slot).toBe(1);
    expect(M.samePoint(call.target, t.pk)).toBe(true);
    expect(call.incoming).toHaveLength(4);
    expect(call.incoming.slice(0, 2)).toEqual(waiting);
    expect(next.outgoing).toEqual([{ target: t.pk, ephemeral: call.ephemeral, slot: 1 }]);
    expect(ps.outgoing).toEqual([]); // the input state is not changed
    // Derived from the key and the target, so the record can be rebuilt (see recovery.sim.test.ts).
    expect(call.ephemeral).toBe(M.derivedEphemeral(me.sk, t.pk));
    expect(M.prepareSignal(ps, l, t.pk).call!.ephemeral).toBe(call.ephemeral);
    expect(M.prepareSignal(ps, l, id().pk).call!.ephemeral).not.toBe(call.ephemeral);
  });

  it('prepareConfirm and prepareNote carry the seal or target and pad the rest', () => {
    const [me, t] = [id(), id()];
    const sig = sigTo(t, 5);
    const c = M.prepareConfirm(stateOf(me, [sig]), sig).call!;
    expect([c.target, c.ephemeral, c.slot]).toEqual([sig.target, sig.ephemeral, 5]);
    expect(c.incoming).toHaveLength(4);
    const n = M.prepareNote(stateOf(me), t.pk).call!;
    expect(M.samePoint(n.target, t.pk)).toBe(true);
    expect(n.incoming).toHaveLength(4);
  });

  it('refuses to prepare anything without a member key', () => {
    const t = id();
    const l = fakeLedger({});
    const noKey = emptyPrivateState();
    const err = 'No member key in private state';
    expect(() => M.prepareSignal(noKey, l, t.pk)).toThrow(err);
    expect(() => M.prepareRespond(noKey, l, sigTo(t))).toThrow(err);
    expect(() => M.prepareNote(noKey, t.pk)).toThrow(err);
    expect(() => M.pendingActions(l, noKey)).toThrow(err);
  });
});
