// Cleave: shared helpers for the simulator tests. A room is a deployed contract
// with admitted members; each member's client acts through the SDK, the same way
// the app does.
// SPDX-License-Identifier: Apache-2.0
import {
  ChargedState,
  CompactTypeUnsignedInteger,
  StateValue,
  type JubjubPoint,
} from '@midnight-ntwrk/compact-runtime';
import {
  Contract,
  emptyPrivateState,
  ledger,
  pureCircuits,
  witnesses,
  type CleavePrivateState,
  type Ledger,
  type Witnesses,
} from '../../contract/index.js';
import * as M from '../cleave.js';
import { encodeProfile, type Profile } from '../profile.js';
import { collectPublicBytes, Sim } from './sim.js';

export type CleaveSim = Sim<Contract<CleavePrivateState>, CleavePrivateState, Ledger>;
export type Circuit = 'signal' | 'respond' | 'confirm' | 'leaveNote' | 'setProfile' | 'stamp';

export interface Member {
  readonly name: string;
  readonly sk: bigint;
  readonly pk: JubjubPoint;
  ps: CleavePrivateState;
}

/**
 * Witness overrides for attack tests. The real memberPath witness only ever
 * returns an honest path; a dishonest client can return anything, so tests
 * swap it to show the circuit itself refuses.
 */
export interface Hooks {
  memberPath?: Witnesses<CleavePrivateState>['memberPath'];
}

export interface Room {
  sim: CleaveSim;
  m: Record<string, Member>;
  hooks: Hooks;
}

export const ADMIN_SECRET = crypto.getRandomValues(new Uint8Array(32));
export const adminState = (): CleavePrivateState => ({ ...emptyPrivateState(), adminSecret: ADMIN_SECRET });

export const profileFor = (name: string): Profile => ({
  headline: `${name} · builder`,
  about: `I'm ${name}. I build on Midnight.`,
  link: `github.com/${name}`,
  openTo: ['build', 'talk'],
});

/** A fresh key that nobody has admitted. */
export function newMember(name = 'outsider'): Member {
  const id = M.newIdentity();
  return { name, sk: id.secretKey, pk: id.publicKey, ps: { ...emptyPrivateState(), secretKey: id.secretKey } };
}

/** Deploys a room and admits `names`, each under its own new key. */
export async function setup(names: string[]): Promise<Room> {
  const hooks: Hooks = {};
  const w: Witnesses<CleavePrivateState> = {
    ...witnesses,
    memberPath: (ctx, pk) => (hooks.memberPath ?? witnesses.memberPath)(ctx, pk),
  };
  const sim = (await Sim.deploy({
    contract: new Contract<CleavePrivateState>(w),
    ledger,
    privateState: adminState(),
  })) as CleaveSim;
  const m: Record<string, Member> = {};
  for (const name of names) m[name] = await admit(sim, name);
  return { sim, m, hooks };
}

/** The admin admits a new member under `handle`. */
export async function admit(sim: CleaveSim, handle: string, who: Member = newMember(handle)): Promise<Member> {
  sim.privateState = adminState();
  await sim.call('admit', M.handleBytes(handle), who.pk, encodeProfile(profileFor(handle)));
  return who;
}

/** Runs `circuit` as `who` with prepared private state; keeps it only on success. */
export async function act(
  sim: CleaveSim,
  who: Member,
  prepared: CleavePrivateState,
  circuit: Circuit,
  ...args: unknown[]
): Promise<void> {
  sim.privateState = prepared;
  await (sim.call as (c: Circuit, ...a: unknown[]) => Promise<unknown>)(circuit, ...args);
  who.ps = { ...prepared, call: undefined };
}

export const signal = (sim: CleaveSim, from: Member, to: Member): Promise<void> =>
  act(sim, from, M.prepareSignal(from.ps, sim.ledger(), to.pk), 'signal');

/** What a member's client does on every sync: confirm or respond until nothing is left. */
export async function sync(sim: CleaveSim, who: Member): Promise<string[]> {
  const did: string[] = [];
  for (let round = 0; round < 20; round++) {
    const todo = M.pendingActions(sim.ledger(), who.ps);
    if (todo.length === 0) break;
    const a = todo[0]!;
    if (a.kind === 'confirm') await act(sim, who, M.prepareConfirm(who.ps, a.sig), 'confirm');
    else await act(sim, who, M.prepareRespond(who.ps, sim.ledger(), a.sig), 'respond');
    did.push(a.kind);
  }
  return did;
}

/** Syncs every member, again and again, until a full pass does nothing. Returns the number of calls made. */
export async function syncAll(sim: CleaveSim, members: readonly Member[]): Promise<number> {
  let calls = 0;
  for (let pass = 0; pass < 20; pass++) {
    let did = 0;
    for (const x of members) did += (await sync(sim, x)).length;
    calls += did;
    if (did === 0) return calls;
  }
  throw new Error('members never stopped acting');
}

/** Modular inverse mod the Jubjub order. */
export function inv(k: bigint): bigint {
  let [r, base, ex] = [1n, k % M.JUBJUB_ORDER, M.JUBJUB_ORDER - 2n];
  while (ex > 0n) {
    if (ex & 1n) r = (r * base) % M.JUBJUB_ORDER;
    base = (base * base) % M.JUBJUB_ORDER;
    ex >>= 1n;
  }
  return r;
}

/**
 * The v1 forgery: the point x = (e / skA)·pkB, so that skA·x = e·pkB. In v1 the
 * answer was H(2, skA·x, s), the same value the target posts, so A could answer
 * for B. v2 also hashes x, and x is not the envelope e·G.
 */
export const v1Forgery = (sender: Member, target: Member, ephemeral: bigint): JubjubPoint =>
  pureCircuits.dh(target.pk, (ephemeral * inv(sender.sk)) % M.JUBJUB_ORDER);

export const le32 = (x: bigint): Uint8Array => {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = Number((x >> BigInt(8 * i)) & 0xffn);
  return out;
};
export const be32 = (x: bigint): Uint8Array => le32(x).reverse();

/** The seal state: everything outside the directory, member tree and profiles, which hold public keys by design. */
export const signalState = (l: Ledger) => ({
  inbox: l.inbox,
  spent: l.spent,
  responses: l.responses,
  matches: l.matches,
  notes: l.notes,
});

/**
 * Throws if any scalar or coordinate appears, in either byte order, in `scope`
 * (the whole ledger by default). Names the secret and where it was found.
 */
export function assertScalarsHidden(scope: unknown, secrets: Record<string, bigint>): void {
  const blobs = collectPublicBytes(scope).map(({ label, bytes }) => ({ label, hex: M.toHex(bytes) }));
  for (const [name, v] of Object.entries(secrets)) {
    for (const enc of [le32(v), be32(v)]) {
      const h = M.toHex(enc);
      const hit = blobs.find((b) => b.hex.includes(h));
      if (hit) throw new Error(`${name} leaked into public state at ${hit.label}`);
    }
  }
}

/** Every hash in the seal state, as hex. */
export const allPublicHex = (l: Ledger): Set<string> =>
  new Set([
    ...[...l.inbox].map(([k]) => M.toHex(k)),
    ...[...l.spent].map(M.toHex),
    ...[...l.responses].map(M.toHex),
    ...[...l.matches].map(M.toHex),
    ...[...l.notes].map(([k]) => M.toHex(k)),
  ]);

/**
 * Everything `viewer` could compute about whether `candidate` sealed for them,
 * using only the viewer's own secret and public data. None of it may appear on
 * chain unless the viewer has sealed back. Pass `inbox` (the viewer's myInbox)
 * to skip rescanning it for every candidate.
 */
export function viewerGuesses(
  l: Ledger,
  viewer: Member,
  candidate: Member,
  inbox: readonly { ephemeral: JubjubPoint }[] = M.myInbox(l, viewer.sk),
): string[] {
  const s = M.pairSecret(viewer.sk, candidate.pk);
  const guesses = [
    pureCircuits.matchId(s),
    pureCircuits.h2(4n, s, candidate.pk), // a leaky pair-nullifier form
    pureCircuits.h2(4n, s, viewer.pk),
    pureCircuits.h1(5n, s),
    pureCircuits.h1(1n, s),
    pureCircuits.noteIndex(s, candidate.pk),
    pureCircuits.noteIndex(s, viewer.pk),
  ];
  for (const { ephemeral } of inbox) {
    guesses.push(M.answerTag(ephemeral, viewer.sk, s));
    guesses.push(pureCircuits.responseTag(ephemeral, ephemeral, s));
    guesses.push(pureCircuits.h2(2n, pureCircuits.dh(ephemeral, viewer.sk), s)); // the v1 answer form
  }
  return guesses.map(M.toHex);
}

/** Every byte string in public state, as hex, for before/after comparisons. */
export const publicSnapshot = (l: Ledger): string[] =>
  collectPublicBytes(l)
    .map(({ label, bytes }) => `${label}=${M.toHex(bytes)}`)
    .concat([`memberCount=${l.memberCount}`, `signalCount=${l.signalCount}`, `matchCount=${l.matchCount}`])
    .sort();

/** Index of `memberCount` in the contract's top-level state array (see the compiled ledger getter). */
const MEMBER_COUNT_INDEX = 4;

/**
 * Sets the memberCount counter directly in the simulator's state, so the
 * 1024-member cap can be tested without 1024 admits. Test-only: it reaches into
 * the simulator's private state.
 */
export function forceMemberCount(sim: CleaveSim, n: bigint): void {
  const holder = sim as unknown as { state: ChargedState };
  const fields = holder.state.state.asArray();
  if (!fields) throw new Error('unexpected ledger layout');
  const u64 = new CompactTypeUnsignedInteger(18446744073709551615n, 8);
  let root = StateValue.newArray();
  fields.forEach((f, i) => {
    root = root.arrayPush(
      i === MEMBER_COUNT_INDEX ? StateValue.newCell({ value: u64.toValue(n), alignment: u64.alignment() }) : f,
    );
  });
  holder.state = new ChargedState(root);
  if (sim.ledger().memberCount !== n) throw new Error('memberCount is not where the test expects it');
}

/** A small seeded PRNG (mulberry32), so a failing random room can be replayed from its seed. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher–Yates shuffle with a seeded PRNG. */
export function shuffle<T>(xs: readonly T[], rand: () => number): T[] {
  const out = [...xs];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
