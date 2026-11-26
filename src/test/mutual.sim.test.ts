// Mutual: simulator tests. They run the compiled contract with compact-runtime
// and need no proof server, node or indexer.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import {
  Contract,
  emptyPrivateState,
  ledger,
  pureCircuits,
  witnesses,
  type Ledger,
  type MutualPrivateState,
} from '../../contract/index.js';
import * as M from '../mutual.js';
import { collectPublicBytes, expectRejects, Sim } from './sim.js';

type MutualSim = Sim<Contract<MutualPrivateState>, MutualPrivateState, Ledger>;
type Circuit = 'signal' | 'respond' | 'confirm';
interface Member {
  readonly name: string;
  readonly sk: bigint;
  readonly pk: JubjubPoint;
  ps: MutualPrivateState;
}

const ADMIN_SECRET = crypto.getRandomValues(new Uint8Array(32));
const adminState = (): MutualPrivateState => ({ ...emptyPrivateState(), adminSecret: ADMIN_SECRET });

async function setup(names: string[]): Promise<{ sim: MutualSim; m: Record<string, Member> }> {
  const sim = (await Sim.deploy({
    contract: new Contract<MutualPrivateState>(witnesses),
    ledger,
    privateState: adminState(),
  })) as MutualSim;
  const m: Record<string, Member> = {};
  for (const name of names) {
    const id = M.newIdentity();
    m[name] = { name, sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } };
    sim.privateState = adminState();
    await sim.call('admit', M.handleBytes(name), id.publicKey);
  }
  return { sim, m };
}

/** Runs `circuit` as `who` with prepared private state; keeps it only on success. */
async function act(sim: MutualSim, who: Member, prepared: MutualPrivateState, circuit: Circuit): Promise<void> {
  sim.privateState = prepared;
  await sim.call(circuit);
  who.ps = { ...prepared, call: undefined };
}

const signal = (sim: MutualSim, from: Member, to: Member) =>
  act(sim, from, M.prepareSignal(from.ps, sim.ledger(), to.pk), 'signal');

/** What a member's client does on every sync: confirm or respond until nothing is left. */
async function sync(sim: MutualSim, who: Member): Promise<string[]> {
  const did: string[] = [];
  for (let round = 0; round < 10; round++) {
    const todo = M.pendingActions(sim.ledger(), who.ps);
    if (todo.length === 0) break;
    const a = todo[0]!;
    if (a.kind === 'confirm') await act(sim, who, M.prepareConfirm(who.ps, a.sig), 'confirm');
    else await act(sim, who, M.prepareRespond(who.ps, sim.ledger(), a.sig), 'respond');
    did.push(a.kind);
  }
  return did;
}

const le32 = (x: bigint): Uint8Array => {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number((x >> BigInt(8 * i)) & 0xffn);
  return out;
};
const be32 = (x: bigint): Uint8Array => le32(x).reverse();

/** Public byte strings outside the directory and member tree, which hold public keys by design. */
const signalState = (l: Ledger) => ({
  inbox: l.inbox,
  spent: l.spent,
  responses: l.responses,
  matches: l.matches,
});

/** Throws if any scalar or point coordinate appears, in either byte order, in the signal state. */
function assertNoneInSignalState(l: Ledger, secrets: Record<string, bigint>): void {
  const blobs = collectPublicBytes(signalState(l)).map(({ label, bytes }) => ({ label, hex: M.toHex(bytes) }));
  for (const [name, v] of Object.entries(secrets)) {
    for (const enc of [le32(v), be32(v)]) {
      const h = M.toHex(enc);
      const hit = blobs.find((b) => b.hex.includes(h));
      if (hit) throw new Error(`${name} leaked into public state at ${hit.label}`);
    }
  }
}

/** Every value in the signal state, as hex. */
const allPublicHex = (l: Ledger): Set<string> =>
  new Set([
    ...[...l.inbox].flatMap(([k]) => [M.toHex(k)]),
    ...[...l.spent].map(M.toHex),
    ...[...l.responses].map(M.toHex),
    ...[...l.matches].map(M.toHex),
  ]);

/**
 * Everything `viewer` could compute about whether `candidate` signalled them,
 * using only the viewer's own secret and public data. None of it may appear on
 * chain unless the viewer has signalled back.
 */
function viewerGuesses(l: Ledger, viewer: Member, candidate: Member): string[] {
  const s = M.pairSecret(viewer.sk, candidate.pk);
  const guesses = [
    pureCircuits.matchId(s),
    pureCircuits.h2(4n, s, candidate.pk), // the old leaky pair-nullifier form
    pureCircuits.h2(4n, s, viewer.pk),
    pureCircuits.h1(5n, s),
    pureCircuits.h1(1n, s),
    pureCircuits.inboxTag(M.pairSecret(viewer.sk, candidate.pk)),
  ];
  for (const { ephemeral } of M.myInbox(l, viewer.sk)) {
    guesses.push(pureCircuits.responseTag(pureCircuits.dh(ephemeral, viewer.sk), s));
    guesses.push(pureCircuits.responseTag(ephemeral, s));
  }
  return guesses.map(M.toHex);
}

describe('membership and admin', () => {
  it('only the admin admits members, and handles are unique', async () => {
    const { sim, m } = await setup(['acme', 'ada']);
    expect(sim.ledger().memberCount).toBe(2n);
    expect(M.directory(sim.ledger()).map((d) => d.handle)).toEqual(expect.arrayContaining(['acme', 'ada']));

    sim.privateState = { ...emptyPrivateState(), adminSecret: crypto.getRandomValues(new Uint8Array(32)) };
    await expectRejects(() => sim.call('admit', M.handleBytes('mallory'), M.newIdentity().publicKey), 'Only the admin');

    sim.privateState = adminState();
    await expectRejects(() => sim.call('admit', M.handleBytes('acme'), M.newIdentity().publicKey), 'Handle already taken');
    expect(m['acme']!.pk).toBeDefined();
  });

  it('a non-member cannot signal, nobody can target a non-member, and nobody can signal themselves', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const outsider: Member = { name: 'x', ...newMember() };
    await expectRejects(() => signal(sim, outsider, m['a']!), 'Not a member');
    await expectRejects(() => act(sim, m['a']!, M.prepareSignal(m['a']!.ps, sim.ledger(), outsider.pk), 'signal'), 'Not a member');
    await expectRejects(() => signal(sim, m['a']!, m['a']!), "can't signal yourself");
    expect(sim.ledger().signalCount).toBe(0n);
  });
});

function newMember(): Omit<Member, 'name'> {
  const id = M.newIdentity();
  return { sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } };
}

describe('one-sided interest stays invisible', () => {
  it('A → B alone: no match, and B learns only that someone signalled, never who', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    const l = sim.ledger();

    expect(l.signalCount).toBe(1n);
    expect(l.matchCount).toBe(0n);
    expect(M.isMatched(l, a.sk, b.pk)).toBe(false);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(false);

    // B can count admirers. A and C have none.
    expect(M.admirerCount(l, b.sk)).toBe(1);
    expect(M.admirerCount(l, a.sk)).toBe(0);
    expect(M.admirerCount(l, c.sk)).toBe(0);

    // Nothing B can compute singles out A over C.
    const pub = allPublicHex(l);
    for (const candidate of [a, c]) {
      for (const g of viewerGuesses(l, b, candidate)) expect(pub.has(g)).toBe(false);
    }
    // C, a bystander, can't tell either.
    for (const candidate of [a, b]) {
      for (const g of viewerGuesses(l, c, candidate)) expect(pub.has(g)).toBe(false);
    }

    // No secret, no ephemeral, no shared point and no member key outside the directory.
    const s = M.pairSecret(a.sk, b.pk);
    const e = a.ps.outgoing[0]!.ephemeral;
    assertNoneInSignalState(l, {
      'A secret key': a.sk,
      'B secret key': b.sk,
      ephemeral: e,
      'shared point x': s.x,
      'shared point y': s.y,
      'A public key x': a.pk.x,
      'A public key y': a.pk.y,
      'B public key x': b.pk.x,
      'B public key y': b.pk.y,
    });
  });

  it('confirm is refused until the other side answers, and only the author can confirm', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm'), 'Not mutual (yet)');
    // C claims A's signal but doesn't know its ephemeral.
    const forged = { target: b.pk, ephemeral: M.randomScalar(), slot: 0 };
    await expectRejects(() => act(sim, c, M.prepareConfirm(c.ps, forged), 'confirm'), 'No such signal');
    expect(sim.ledger().matchCount).toBe(0n);
  });
});

describe('mutual interest becomes a match for the pair only', () => {
  it('A → B, then B → A: the match is recorded and only A and B can see it', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await signal(sim, b, a); // B's signal also answers A's entry in B's inbox
    expect(M.isMatched(sim.ledger(), b.sk, a.pk)).toBe(false); // not until A's client syncs

    expect(await sync(sim, a)).toEqual(['confirm']);
    const l = sim.ledger();
    expect(l.matchCount).toBe(1n);
    expect(M.isMatched(l, a.sk, b.pk)).toBe(true);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(true);
    expect(await sync(sim, b)).toEqual([]); // nothing left for B to do

    // C sees one match on chain but can't tell whose.
    expect(M.isMatched(l, c.sk, a.pk)).toBe(false);
    expect(M.isMatched(l, c.sk, b.pk)).toBe(false);

    await expectRejects(() => act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm'), 'Already matched');
  });

  it('order does not matter: two signals that miss each other still match after a respond', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    // B prepares against the ledger before A's signal lands, so B's signal
    // doesn't answer A's entry, as if both signalled at the same moment.
    const before = sim.ledger();
    const bPrepared = M.prepareSignal(b.ps, before, a.pk);
    await signal(sim, a, b);
    await act(sim, b, bPrepared, 'signal');

    expect(M.canConfirm(sim.ledger(), a.sk, a.ps.outgoing[0]!)).toBe(false);
    expect(M.canConfirm(sim.ledger(), b.sk, b.ps.outgoing[0]!)).toBe(false);

    expect(await sync(sim, a)).toEqual(['respond']); // A answers B's entry
    expect(await sync(sim, b)).toEqual(['confirm']); // B sees the answer and confirms
    const l = sim.ledger();
    expect(M.isMatched(l, a.sk, b.pk)).toBe(true);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(true);
    expect(l.matchCount).toBe(1n);
  });

  it('a forged one-sided match (contract v1 limit) is never shown as mutual to the person who never sealed', async () => {
    const { sim, m } = await setup(['a', 'b']);
    const [a, b] = [m['a']!, m['b']!];
    // A seals for B and, in the same transaction, smuggles a fake "incoming" point
    // x = (e / skA)·pkB, so that skA·x = e·pkB: the answer only B should be able to post.
    const prepared = M.prepareSignal(a.ps, sim.ledger(), b.pk);
    const e = prepared.call!.ephemeral;
    const inv = (k: bigint) => {
      let [r, base, ex] = [1n, k % M.JUBJUB_ORDER, M.JUBJUB_ORDER - 2n];
      while (ex > 0n) {
        if (ex & 1n) r = (r * base) % M.JUBJUB_ORDER;
        base = (base * base) % M.JUBJUB_ORDER;
        ex >>= 1n;
      }
      return r;
    };
    const forged = pureCircuits.dh(b.pk, (e * inv(a.sk)) % M.JUBJUB_ORDER);
    const incoming = [forged, ...prepared.call!.incoming.slice(1)];
    await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'signal');
    await act(sim, a, M.prepareConfirm(a.ps, a.ps.outgoing[0]!), 'confirm');

    const l = sim.ledger();
    // v1 accepts the record: a match id exists for the pair although B never sealed...
    expect(M.alreadySignalled(l, b.sk, a.pk)).toBe(false);
    expect(M.isMatched(l, b.sk, a.pk)).toBe(true);
    // ...but an honest client never calls it mutual, because B did not seal for A.
    expect(M.isMutual(l, b.sk, a.pk)).toBe(false);
  });

  it('answers to strangers are noise: C → B with B → A does not match anyone', async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, c, b);
    await signal(sim, b, a); // B answers C's entry, but in the A-pair channel
    for (const x of [a, b, c]) expect(await sync(sim, x)).not.toContain('confirm');
    expect(sim.ledger().matchCount).toBe(0n);
  });
});

describe('rate limits and replay', () => {
  it('a member can signal each person only once', async () => {
    const { sim, m } = await setup(['a', 'b']);
    await signal(sim, m['a']!, m['b']!);
    await expectRejects(() => signal(sim, m['a']!, m['b']!), 'already signalled');
  });

  it('a member has 8 signal slots, and slots cannot be reused or exceeded', async () => {
    const names = ['a', ...Array.from({ length: 9 }, (_, i) => `t${i}`)];
    const { sim, m } = await setup(names);
    const a = m['a']!;
    for (let i = 0; i < 8; i++) await signal(sim, a, m[`t${i}`]!);
    expect(M.slotsLeft(sim.ledger(), a.sk)).toBe(0);
    expect(() => M.prepareSignal(a.ps, sim.ledger(), m['t8']!.pk)).toThrow('No signal slots left');

    const base = { target: m['t8']!.pk, ephemeral: M.randomScalar(), incoming: M.padIncoming([]) };
    await expectRejects(() => act(sim, a, { ...a.ps, call: { ...base, slot: 0 } }, 'signal'), 'Signal slot already used');
    await expectRejects(() => act(sim, a, { ...a.ps, call: { ...base, slot: 8 } }, 'signal'), 'No signal slots left');
  });
});

describe('unlinkability', () => {
  it("two signals from the same member share nothing, and each target finds only its own", async () => {
    const { sim, m } = await setup(['a', 'b', 'c']);
    const [a, b, c] = [m['a']!, m['b']!, m['c']!];
    await signal(sim, a, b);
    await signal(sim, a, c);
    const l = sim.ledger();

    const [sb, sc] = a.ps.outgoing;
    expect(M.samePoint(M.publicKey(sb!.ephemeral), M.publicKey(sc!.ephemeral))).toBe(false);

    // Every value on chain is distinct: no repeated nullifier, tag or ephemeral.
    const values = [
      ...[...l.inbox].flatMap(([k, e]) => [M.toHex(k), M.pointKey(e)]),
      ...[...l.spent].map(M.toHex),
      ...[...l.responses].map(M.toHex),
    ];
    expect(new Set(values).size).toBe(values.length);

    const inB = M.myInbox(l, b.sk);
    const inC = M.myInbox(l, c.sk);
    expect(inB).toHaveLength(1);
    expect(inC).toHaveLength(1);
    expect(M.toHex(inB[0]!.tag)).not.toBe(M.toHex(inC[0]!.tag));
    // Neither target can tell that the other entry is the same sender's.
    expect(M.myInbox(l, b.sk).some((x) => M.toHex(x.tag) === M.toHex(inC[0]!.tag))).toBe(false);
  });
});
