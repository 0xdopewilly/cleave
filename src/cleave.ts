// Cleave SDK: key generation, inbox scanning, and the per-call inputs that the
// witnesses read. Every hash and curve operation goes through the contract's
// exported pure circuits, so off-chain values match the circuit exactly.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: it uses Web Crypto and nothing from node:*.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../contract/index.js';
import type { CleavePrivateState, OutgoingSignal } from '../contract/witnesses.js';

/** Order of the Jubjub prime-order subgroup (the scalar modulus). */
export const JUBJUB_ORDER = 0x0e7db4ea6533afa906673b0101343b00a6682093ccc81082d0970e5ed6f72cb7n;
/** Signals each member may send. It must match `i < 8` in the contract. */
export const SLOTS = 8;
/** Inbox entries answered per call. It must match Vector<4> in the contract. */
export const INCOMING = 4;

/** A uniform scalar in [1, order): 512 random bits reduced mod the order. */
export function randomScalar(): bigint {
  const b = new Uint8Array(64);
  crypto.getRandomValues(b);
  let x = 0n;
  for (const v of b) x = (x << 8n) | BigInt(v);
  const s = x % JUBJUB_ORDER;
  return s === 0n ? randomScalar() : s;
}

export const publicKey = (sk: bigint): JubjubPoint => pureCircuits.publicKey(sk);
export const samePoint = (a: JubjubPoint, b: JubjubPoint): boolean => a.x === b.x && a.y === b.y;
export const pointKey = (p: JubjubPoint): string => `${p.x.toString(16)}:${p.y.toString(16)}`;
export const bytesEqual = (a: Uint8Array, b: Uint8Array): boolean =>
  a.length === b.length && a.every((v, i) => v === b[i]);
export const toHex = (b: Uint8Array): string => Array.from(b, (v) => v.toString(16).padStart(2, '0')).join('');

/** Directory handles are UTF-8 strings of up to 32 bytes, zero-padded. */
export function handleBytes(handle: string): Uint8Array {
  const enc = new TextEncoder().encode(handle);
  if (enc.length === 0 || enc.length > 32) throw new Error('Handle must be 1–32 bytes');
  const out = new Uint8Array(32);
  out.set(enc);
  return out;
}
export const handleString = (b: Uint8Array): string => new TextDecoder().decode(b).replace(/\0+$/, '');

/** A fresh member identity. Keep `secretKey` on the device; share `publicKey`. */
export function newIdentity(): { secretKey: bigint; publicKey: JubjubPoint } {
  const secretKey = randomScalar();
  return { secretKey, publicKey: publicKey(secretKey) };
}

/** The point only `sk`'s owner and `them` can compute: sk·pkThem. */
export const pairSecret = (sk: bigint, them: JubjubPoint): JubjubPoint => pureCircuits.dh(them, sk);

/** The public directory as [handle, publicKey] pairs. */
export function directory(ledger: Ledger): { handle: string; publicKey: JubjubPoint }[] {
  return [...ledger.directory].map(([h, pk]) => ({ handle: handleString(h), publicKey: pk }));
}

/** Inbox entries addressed to this member. It shows how many, never who. */
export function myInbox(ledger: Ledger, sk: bigint): { tag: Uint8Array; ephemeral: JubjubPoint }[] {
  const out: { tag: Uint8Array; ephemeral: JubjubPoint }[] = [];
  for (const [tag, e] of ledger.inbox) {
    // The identity point matches every member's scan; v2 refuses it, so never treat it as a seal.
    if (e.x === 0n) continue;
    if (bytesEqual(pureCircuits.inboxTag(pureCircuits.dh(e, sk)), tag)) out.push({ tag, ephemeral: e });
  }
  return out;
}

/** How many members have signalled this member. It never says which ones. */
export const admirerCount = (ledger: Ledger, sk: bigint): number => myInbox(ledger, sk).length;

/** The first unused signal slot, or undefined when all SLOTS are spent. */
export function nextFreeSlot(ledger: Ledger, sk: bigint): number | undefined {
  for (let i = 0; i < SLOTS; i++) {
    if (!ledger.spent.member(pureCircuits.slotNullifier(sk, BigInt(i)))) return i;
  }
  return undefined;
}

export const slotsLeft = (ledger: Ledger, sk: bigint): number => {
  let n = 0;
  for (let i = 0; i < SLOTS; i++) if (!ledger.spent.member(pureCircuits.slotNullifier(sk, BigInt(i)))) n++;
  return n;
};

/** Whether this member has already signalled `target`. Only they can compute this. */
export const alreadySignalled = (ledger: Ledger, sk: bigint, target: JubjubPoint): boolean =>
  ledger.spent.member(pureCircuits.pairNullifier(sk, target));

/** Whether this member and `them` have a recorded match. Only the pair can compute this. */
export const isMatched = (ledger: Ledger, sk: bigint, them: JubjubPoint): boolean =>
  ledger.matches.member(pureCircuits.matchId(pairSecret(sk, them)));

/**
 * Whether this member and `them` are mutual: a match id is on chain AND this member really sealed
 * for them. Contract v2 only records a match when both sides sealed, so this equals isMatched there.
 * The extra check stays as defence in depth: in contract v1 a dishonest member could forge the
 * target's answer and record a one-sided match id, and this keeps such a record from ever being
 * shown as mutual to the person who never sealed.
 */
export const isMutual = (ledger: Ledger, sk: bigint, them: JubjubPoint): boolean =>
  alreadySignalled(ledger, sk, them) && isMatched(ledger, sk, them);

/** The answer `sk`'s owner posts to envelope `x` for the pair sharing `s`: H(2, x, sk·x, s). */
export const answerTag = (x: JubjubPoint, sk: bigint, s: JubjubPoint): Uint8Array =>
  pureCircuits.responseTag(x, pureCircuits.dh(x, sk), s);

/** Whether `them` has answered our signal, so that `confirm` will succeed. */
export function canConfirm(ledger: Ledger, sk: bigint, sig: OutgoingSignal): boolean {
  const envelope = publicKey(sig.ephemeral);
  const p = pureCircuits.dh(sig.target, sig.ephemeral);
  return (
    ledger.responses.member(pureCircuits.responseTag(envelope, p, pairSecret(sk, sig.target))) &&
    !isMatched(ledger, sk, sig.target)
  );
}

/** Pads to exactly INCOMING points with random ones, which are indistinguishable from real entries. */
export function padIncoming(points: readonly JubjubPoint[]): JubjubPoint[] {
  if (points.length > INCOMING) throw new Error(`At most ${INCOMING} entries per call`);
  const out = [...points];
  while (out.length < INCOMING) out.push(publicKey(randomScalar()));
  return out;
}

/** Inbox entries we haven't answered yet for `target`. */
export function unanswered(ledger: Ledger, sk: bigint, target: JubjubPoint): JubjubPoint[] {
  const s = pairSecret(sk, target);
  return myInbox(ledger, sk)
    .map((x) => x.ephemeral)
    .filter((e) => !ledger.responses.member(answerTag(e, sk, s)));
}

const requireKey = (ps: CleavePrivateState): bigint => {
  if (ps.secretKey === undefined) throw new Error('No member key in private state');
  return ps.secretKey;
};

/**
 * Private state for `signal()` to `target`. It answers up to INCOMING inbox
 * entries in the same transaction. The returned state already records the
 * outgoing signal; if the call fails, keep the previous state.
 */
export function prepareSignal(ps: CleavePrivateState, ledger: Ledger, target: JubjubPoint): CleavePrivateState {
  const sk = requireKey(ps);
  const slot = nextFreeSlot(ledger, sk);
  if (slot === undefined) throw new Error('No signal slots left');
  const ephemeral = randomScalar();
  const incoming = padIncoming(unanswered(ledger, sk, target).slice(0, INCOMING));
  return {
    ...ps,
    call: { target, ephemeral, slot, incoming },
    outgoing: [...ps.outgoing, { target, ephemeral, slot }],
  };
}

/** Private state for `respond()`: answer entries that arrived after we signalled `sig.target`. */
export function prepareRespond(ps: CleavePrivateState, ledger: Ledger, sig: OutgoingSignal): CleavePrivateState {
  const sk = requireKey(ps);
  const incoming = padIncoming(unanswered(ledger, sk, sig.target).slice(0, INCOMING));
  return { ...ps, call: { target: sig.target, ephemeral: sig.ephemeral, slot: sig.slot, incoming } };
}

/** Private state for `confirm()` on our signal to `sig.target`. */
export function prepareConfirm(ps: CleavePrivateState, sig: OutgoingSignal): CleavePrivateState {
  return { ...ps, call: { target: sig.target, ephemeral: sig.ephemeral, slot: sig.slot, incoming: padIncoming([]) } };
}

/** Private state for `leaveNote()` to a member we matched with. Only `target` and the key matter. */
export function prepareNote(ps: CleavePrivateState, target: JubjubPoint): CleavePrivateState {
  requireKey(ps);
  return { ...ps, call: { target, ephemeral: 1n, slot: 0, incoming: padIncoming([]) } };
}

/**
 * What this member's client should do next: confirm any answered signal, and
 * answer new inbox entries for each target it has signalled. A client runs
 * this on every sync, so a match lands no matter who signalled first.
 */
export function pendingActions(
  ledger: Ledger,
  ps: CleavePrivateState,
): ({ kind: 'confirm'; sig: OutgoingSignal } | { kind: 'respond'; sig: OutgoingSignal; count: number })[] {
  const sk = requireKey(ps);
  const out: ({ kind: 'confirm'; sig: OutgoingSignal } | { kind: 'respond'; sig: OutgoingSignal; count: number })[] =
    [];
  for (const sig of ps.outgoing) {
    if (isMatched(ledger, sk, sig.target)) continue;
    if (canConfirm(ledger, sk, sig)) {
      out.push({ kind: 'confirm', sig });
      continue;
    }
    const n = unanswered(ledger, sk, sig.target).length;
    if (n > 0) out.push({ kind: 'respond', sig, count: n });
  }
  return out;
}
