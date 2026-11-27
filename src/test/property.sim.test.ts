// Cleave: property tests over random rooms. Each room is built from a seed:
// random members seal for random others, in random order, while random clients
// sync in between. Once every client has synced, the ledger must agree with the
// seal graph exactly. A failing seed can be replayed by number.
// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest';
import { pureCircuits } from '../../contract/index.js';
import * as M from '../cleave.js';
import {
  act,
  allPublicHex,
  rng,
  setup,
  shuffle,
  signal,
  sync,
  syncAll,
  v1Forgery,
  viewerGuesses,
  type CleaveSim,
  type Member,
} from './harness.js';

type Edge = readonly [from: number, to: number];

interface Plan {
  n: number;
  edges: Edge[];
}

const key = ([i, j]: Edge): string => `${i}>${j}`;

/** A random seal graph on 4 to 6 members, with at least one mutual pair and one one-sided seal. */
function plan(seed: number): Plan {
  const rand = rng(seed);
  const n = 4 + Math.floor(rand() * 3);
  const edges: Edge[] = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j && rand() < 0.35) edges.push([i, j]);
  const has = new Set(edges.map(key));
  if (!edges.some(([i, j]) => has.has(key([j, i])))) {
    for (const e of [[0, 1], [1, 0]] as const) if (!has.has(key(e))) edges.push(e);
  }
  const set = new Set(edges.map(key));
  if (!edges.some(([i, j]) => !set.has(key([j, i])))) {
    outer: for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (i !== j && !set.has(key([i, j])) && !set.has(key([j, i]))) {
          edges.push([i, j]);
          break outer;
        }
      }
    }
  }
  return { n, edges: shuffle(edges, rand) };
}

/** Checks every invariant that must hold once all clients have synced (syncAll also left no pending action). */
function checkRoom(sim: CleaveSim, ms: Member[], edges: readonly Edge[]): void {
  const l = sim.ledger();
  const has = new Set(edges.map(key));
  const sealed = (i: number, j: number) => has.has(key([i, j]));
  const mutual: Edge[] = [];
  for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) if (sealed(i, j) && sealed(j, i)) mutual.push([i, j]);

  expect(l.version).toBe(2n);
  expect(l.signalCount).toBe(BigInt(edges.length));
  // The match count is exactly the number of mutual pairs.
  expect(l.matchCount).toBe(BigInt(mutual.length));
  expect(l.matches.size()).toBe(BigInt(mutual.length));

  for (let i = 0; i < ms.length; i++) {
    const me = ms[i]!;
    // Each member counts exactly the seals made for them, and has 8 minus their own left.
    expect(M.admirerCount(l, me.sk)).toBe(edges.filter(([, t]) => t === i).length);
    expect(M.slotsLeft(l, me.sk)).toBe(8 - edges.filter(([f]) => f === i).length);
    for (let j = 0; j < ms.length; j++) {
      if (i === j) continue;
      const them = ms[j]!;
      const both = sealed(i, j) && sealed(j, i);
      expect(M.alreadySignalled(l, me.sk, them.pk)).toBe(sealed(i, j));
      // A one-sided seal never shows as a match, to either side.
      expect(M.isMatched(l, me.sk, them.pk)).toBe(both);
      expect(M.isMutual(l, me.sk, them.pk)).toBe(both);
    }
  }

  // Every recorded match belongs to a pair of members who both sealed.
  const pairOf = new Map<string, Edge>();
  for (let i = 0; i < ms.length; i++) {
    for (let j = i + 1; j < ms.length; j++) {
      pairOf.set(M.toHex(pureCircuits.matchId(M.pairSecret(ms[i]!.sk, ms[j]!.pk))), [i, j]);
    }
  }
  for (const id of l.matches) {
    const pair = pairOf.get(M.toHex(id));
    expect(pair).toBeDefined();
    const [i, j] = pair!;
    expect(l.spent.member(pureCircuits.pairNullifier(ms[i]!.sk, ms[j]!.pk))).toBe(true);
    expect(l.spent.member(pureCircuits.pairNullifier(ms[j]!.sk, ms[i]!.pk))).toBe(true);
  }

  // Whoever did not seal for someone finds nothing on chain about that person.
  const pub = allPublicHex(l);
  for (let v = 0; v < ms.length; v++) {
    const inbox = M.myInbox(l, ms[v]!.sk);
    for (let c = 0; c < ms.length; c++) {
      if (v === c || sealed(v, c)) continue;
      for (const g of viewerGuesses(l, ms[v]!, ms[c]!, inbox)) expect(pub.has(g)).toBe(false);
    }
  }
}

async function room(n: number): Promise<{ sim: CleaveSim; ms: Member[] }> {
  const names = Array.from({ length: n }, (_, i) => `p${i}`);
  const { sim, m } = await setup(names);
  return { sim, ms: names.map((x) => m[x]!) };
}

/** Seals in plan order, and after each one a random client may sync. */
async function runLive(seed: number): Promise<void> {
  const { n, edges } = plan(seed);
  const { sim, ms } = await room(n);
  const rand = rng(seed * 7919);
  for (const [i, j] of edges) {
    await signal(sim, ms[i]!, ms[j]!);
    if (rand() < 0.5) await sync(sim, ms[Math.floor(rand() * n)]!);
  }
  await syncAll(sim, ms);
  checkRoom(sim, ms, edges);
}

/**
 * Every member's first seal is prepared against the same ledger, as if all were
 * sent at the same moment, so none of them answers another. The rest follow.
 */
async function runConcurrent(seed: number): Promise<void> {
  const { n, edges } = plan(seed);
  const { sim, ms } = await room(n);
  const snapshot = sim.ledger();
  const first = new Map<number, Edge>();
  for (const e of edges) if (!first.has(e[0])) first.set(e[0], e);
  const prepared = [...first.values()].map(([i, j]) => ({ who: ms[i]!, ps: M.prepareSignal(ms[i]!.ps, snapshot, ms[j]!.pk) }));
  for (const { who, ps } of shuffle(prepared, rng(seed))) await act(sim, who, ps, 'signal');
  const firsts = new Set([...first.values()].map(key));
  for (const e of edges) if (!firsts.has(key(e))) await signal(sim, ms[e[0]]!, ms[e[1]]!);
  await syncAll(sim, ms);
  checkRoom(sim, ms, edges);
}

describe('random rooms: matches are exactly the mutual pairs', () => {
  it.each([1, 2, 3])('seed %i, clients syncing at random', (seed) => runLive(seed));

  it.each([4, 5])('seed %i, first seals sent at the same moment', (seed) => runConcurrent(seed));

  it.each([6])('seed %i, every one-sided sealer also tries to forge the answer', async (seed) => {
    const { n, edges } = plan(seed);
    const { sim, ms } = await room(n);
    for (const [i, j] of edges) await signal(sim, ms[i]!, ms[j]!);
    const has = new Set(edges.map(key));
    for (const [i, j] of edges) {
      if (has.has(key([j, i]))) continue;
      const [a, b] = [ms[i]!, ms[j]!];
      const sig = a.ps.outgoing.find((s) => M.samePoint(s.target, b.pk))!;
      const prepared = M.prepareRespond(a.ps, sim.ledger(), sig);
      const incoming = [M.publicKey(sig.ephemeral), v1Forgery(a, b, sig.ephemeral), pureCircuits.dh(b.pk, sig.ephemeral), b.pk];
      await act(sim, a, { ...prepared, call: { ...prepared.call!, incoming } }, 'respond');
    }
    await syncAll(sim, ms);
    checkRoom(sim, ms, edges);
  });
});

describe('fixed graphs', () => {
  const all = (n: number): Edge[] => {
    const out: Edge[] = [];
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) out.push([i, j]);
    return out;
  };

  async function run(n: number, edges: Edge[]): Promise<CleaveSim> {
    const { sim, ms } = await room(n);
    for (const [i, j] of edges) await signal(sim, ms[i]!, ms[j]!);
    await syncAll(sim, ms);
    checkRoom(sim, ms, edges);
    return sim;
  }

  it('everyone seals for everyone: every pair matches', async () => {
    const sim = await run(4, all(4));
    expect(sim.ledger().matchCount).toBe(6n);
  });

  it('a one-way ring of five: nobody matches, everyone has one admirer', async () => {
    const sim = await run(5, [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0]]);
    expect(sim.ledger().matchCount).toBe(0n);
  });

  it('four seal for one, who seals back to one of them: exactly one match', async () => {
    const sim = await run(5, [[1, 0], [2, 0], [3, 0], [4, 0], [0, 3]]);
    expect(sim.ledger().matchCount).toBe(1n);
  });
});
