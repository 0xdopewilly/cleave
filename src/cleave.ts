// Cleave SDK: key generation, inbox scanning, and the per-call inputs that the
// witnesses read. Every hash and curve operation goes through the contract's
// exported pure circuits, so off-chain values match the circuit exactly.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: it uses Web Crypto, @noble/hashes and nothing from node:*.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { sha512 } from '@noble/hashes/sha2.js';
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

const be32 = (x: bigint): Uint8Array => {
  const out = new Uint8Array(32);
  for (let i = 31, v = x; i >= 0; i--, v >>= 8n) out[i] = Number(v & 0xffn);
  return out;
};
const EPH_DOMAIN = new TextEncoder().encode('cleave:eph:v1');

/**
 * The one-time key for this member's seal for `target`:
 * SHA-512("cleave:eph:v1" ‖ sk ‖ target.x ‖ target.y ‖ counter) mod the Jubjub order (each value as 32 big-endian
 * bytes, the counter as one byte), with the counter raised in the (2^-251) case that gives 0, which the contract refuses.
 *
 * Why derived and not random: confirm needs e, and a random e lived only in the browser that sealed. A tab closed
 * while the seal was in flight, two tabs overwriting each other's storage, or an old backup restored lost it for
 * good, and with it the pair's match (the pair nullifier stops the seal being redone). Derived, e can always be
 * rebuilt from the member key alone (recoverOutgoing).
 *
 * Privacy is unchanged. e stays a witness and never reaches the ledger. Without sk, e is a PRF output: E = e·G and
 * the inbox tag H(1, e·pkT) are as pseudorandom to everyone else, the target included, as with a random e. The only
 * thing determinism adds is that the same (sk, target) always gives the same E, and the contract already allows one
 * seal per (sk, target) (the pair nullifier H(4, sk, target), also a deterministic function of the same two values),
 * so no second envelope can ever repeat or link to the first. A key reused in another room links through its public
 * key and pair nullifiers already; E adds nothing to that.
 */
export function derivedEphemeral(sk: bigint, target: JubjubPoint): bigint {
  const msg = new Uint8Array(EPH_DOMAIN.length + 3 * 32 + 1);
  msg.set(EPH_DOMAIN, 0);
  msg.set(be32(sk), EPH_DOMAIN.length);
  msg.set(be32(target.x), EPH_DOMAIN.length + 32);
  msg.set(be32(target.y), EPH_DOMAIN.length + 64);
  for (let counter = 0; counter < 256; counter++) {
    msg[msg.length - 1] = counter;
    let x = 0n;
    for (const v of sha512(msg)) x = (x << 8n) | BigInt(v);
    const e = x % JUBJUB_ORDER;
    if (e !== 0n) return e;
  }
  throw new Error('No usable one-time key'); // unreachable: 256 hashes in a row reducing to 0
}

/** Whether the envelope for one-time key `e` addressed to `target` is in the inbox. */
export function envelopeOnLedger(ledger: Ledger, e: bigint, target: JubjubPoint): boolean {
  if (e === 0n) return false;
  const tag = pureCircuits.inboxTag(pureCircuits.dh(target, e));
  if (!ledger.inbox.member(tag)) return false;
  return samePoint(ledger.inbox.lookup(tag), publicKey(e));
}

/**
 * Private state for `signal()` to `target`. It answers up to INCOMING inbox
 * entries in the same transaction. The returned state already records the
 * outgoing signal; if the call fails, keep the previous state. The one-time key
 * is derivedEphemeral(sk, target), so the record can always be rebuilt.
 */
export function prepareSignal(ps: CleavePrivateState, ledger: Ledger, target: JubjubPoint): CleavePrivateState {
  const sk = requireKey(ps);
  const slot = nextFreeSlot(ledger, sk);
  if (slot === undefined) throw new Error('No signal slots left');
  const ephemeral = derivedEphemeral(sk, target);
  const incoming = padIncoming(unanswered(ledger, sk, target).slice(0, INCOMING));
  return {
    ...ps,
    call: { target, ephemeral, slot, incoming },
    outgoing: [...ps.outgoing.filter((o) => !samePoint(o.target, target)), { target, ephemeral, slot }],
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

/** Options for recoverOutgoing and pendingActions. Engines with caches pass them; the defaults read the ledger. */
export interface RecoverOptions {
  /** The room's member keys (defaults to the ledger's directory). This member's own key is skipped. */
  members?: readonly JubjubPoint[];
  /** Whether this key sealed for `target` (defaults to alreadySignalled). */
  sealed?: (target: JubjubPoint) => boolean;
  /** How many of this key's SLOTS are spent (defaults to counting slot nullifiers). */
  slotsUsed?: number;
}

/**
 * Seals this key made that its private state has no record of: every member whose pair nullifier H(4, sk, pk) is
 * spent although `ps.outgoing` has no entry for them (a tab closed while the seal was in flight, storage overwritten
 * by another tab, an old backup restored).
 *
 * - `recovered`: the seal used derivedEphemeral(sk, pk) and its envelope is in the inbox, so the full record is
 *   rebuilt and confirm works as if nothing was lost. Keep these in the private state.
 * - `lost`: an older seal whose random one-time key is gone. It can never be confirmed from this side, but
 *   respond needs no one-time key, so this key can still answer their envelopes and THEIR client records the match.
 *
 * Cheap when nothing is missing: it compares how many slots are spent with how many landed seals are on record,
 * and scans the directory only if the counts differ. A rebuilt slot is a best guess (respond and confirm never read it).
 */
export function recoverOutgoing(
  ledger: Ledger,
  ps: CleavePrivateState,
  opts: RecoverOptions = {},
): { recovered: OutgoingSignal[]; lost: OutgoingSignal[] } {
  const sk = requireKey(ps);
  const sealed = opts.sealed ?? ((t: JubjubPoint) => alreadySignalled(ledger, sk, t));
  const known = new Set<string>();
  for (const o of ps.outgoing) if (!known.has(pointKey(o.target)) && sealed(o.target)) known.add(pointKey(o.target));
  const used = opts.slotsUsed ?? SLOTS - slotsLeft(ledger, sk);
  if (used <= known.size) return { recovered: [], lost: [] };
  const me = publicKey(sk);
  const members = opts.members ?? directory(ledger).map((d) => d.publicKey);
  // Slots on record, so a rebuilt entry gets one that was spent and isn't claimed (only a label: no circuit reads it).
  const claimed = new Set(ps.outgoing.filter((o) => known.has(pointKey(o.target))).map((o) => o.slot));
  const free: number[] = [];
  for (let i = 0; i < SLOTS; i++) if (!claimed.has(i) && ledger.spent.member(pureCircuits.slotNullifier(sk, BigInt(i)))) free.push(i);
  const recovered: OutgoingSignal[] = [];
  const lost: OutgoingSignal[] = [];
  for (const pk of members) {
    if (samePoint(pk, me) || known.has(pointKey(pk)) || !sealed(pk)) continue;
    known.add(pointKey(pk));
    const slot = free.shift() ?? 0;
    const e = derivedEphemeral(sk, pk);
    if (envelopeOnLedger(ledger, e, pk)) recovered.push({ target: pk, ephemeral: e, slot });
    else lost.push({ target: pk, ephemeral: 0n, slot });
    if (known.size >= used) break;
  }
  return { recovered, lost };
}

/** One transaction a member's client owes. `lost`: a seal whose one-time key is gone (see recoverOutgoing); never confirm it. */
export type PendingAction =
  | { kind: 'confirm'; sig: OutgoingSignal }
  | { kind: 'respond'; sig: OutgoingSignal; count: number; lost?: true };

/**
 * What this member's client should do next: confirm any answered signal, and
 * answer new inbox entries for each target it has signalled. A client runs
 * this on every sync, so a match lands no matter who signalled first.
 *
 * Seals on record that never landed (in flight, or failed) are skipped: respond
 * and confirm both require the pair nullifier. Seals that landed without a record
 * are recovered (recoverOutgoing): rebuilt ones act as usual, and lost ones still
 * get their answers, so the other side's client can record the match.
 */
export function pendingActions(ledger: Ledger, ps: CleavePrivateState, opts: RecoverOptions = {}): PendingAction[] {
  const sk = requireKey(ps);
  const sealed = opts.sealed ?? ((t: JubjubPoint) => alreadySignalled(ledger, sk, t));
  const { recovered, lost } = recoverOutgoing(ledger, ps, { ...opts, sealed });
  const out: PendingAction[] = [];
  const done = new Set<string>();
  for (const sig of [...ps.outgoing, ...recovered]) {
    const k = pointKey(sig.target);
    if (done.has(k) || !sealed(sig.target)) continue;
    done.add(k);
    if (isMatched(ledger, sk, sig.target)) continue;
    if (canConfirm(ledger, sk, sig)) {
      out.push({ kind: 'confirm', sig });
      continue;
    }
    const n = unanswered(ledger, sk, sig.target).length;
    if (n > 0) out.push({ kind: 'respond', sig, count: n });
  }
  for (const sig of lost) {
    if (isMatched(ledger, sk, sig.target)) continue;
    const n = unanswered(ledger, sk, sig.target).length;
    if (n > 0) out.push({ kind: 'respond', sig, count: n, lost: true });
  }
  return out;
}
