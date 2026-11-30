// Stamps: an opt-in, permanent record on Midnight that this member, in this
// match, had the file with this SHA-256 at this block. Chat is deniable by design
// (both sides can derive both message keys); a stamp is the opposite, and only
// on request. It proves who stamped which file for the pair and when; it does
// not prove the file was sent or received (either member can stamp any digest).
//
//   digest = SHA-256(plaintext file)
//   index  = H(8, s, author, digest)        (stampIndex in the contract)
//   value  = stampMark(), the same fixed 8 × 32 bytes for every stamp
//
// stamp(digest) runs only for a recorded match and takes `author` from the
// caller's secret scalar, so nobody can stamp in someone else's name. Only the
// pair can compute s, so only the other member can recompute the index for a
// file they hold and check that the author stamped it. The block the entry
// lands in dates it.
//
// What a stamp transaction makes public: the pair's match id H(5, s) (the
// circuit checks it is on the ledger, as leaveNote does), the stamp index, the
// fixed marker, the block, and the fee-paying wallet. So an observer can tell
// that some member of match M stamped some file at block N, and count a match's
// stamps; not who, not which file. The digest never leaves the client.
//
// Permanence rests on the contract's maintenance authority (one key, held by
// the deployer): it added this circuit, and it could add one that rewrites the
// notes map. stampLiveOn() tells a client whether the deployed room has the
// circuit at all.
//
// Stamps live in the contract's `notes` map under their own domain tag. Notes
// are found by their exact index H(6, s, author), so pairNotes and noteLeft
// never see a stamp; code that iterates or counts the map should tell the two
// apart with isStampValue / isStampHex (or noteCounts).
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto only.
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../contract/index.js';
import type { CleavePrivateState } from '../contract/witnesses.js';
import { bytesEqual, padIncoming, pairSecret, publicKey, toHex } from './cleave.js';

/** SHA-256 output size, and the stamp circuit's Bytes<32> argument. */
export const DIGEST_BYTES = 32;
/** The text in the marker's first cell. */
export const STAMP_LABEL = 'cleave:stamp:v1';

/**
 * The stamp circuits of the compiled contract. Looked up when used, so this module still loads (and
 * type-checks) against a build from before stamps; using them there throws a clear error instead.
 */
type StampPure = {
  stampIndex(s: JubjubPoint, author: JubjubPoint, digest: Uint8Array): Uint8Array;
  stampMark(): Uint8Array[];
};
const stampPure = (): StampPure => {
  const p = pureCircuits as unknown as Partial<StampPure>;
  if (typeof p.stampIndex !== 'function' || typeof p.stampMark !== 'function') {
    throw new Error('This build of the contract has no stamp circuit: rebuild contract/managed/cleave from contract/cleave.compact.');
  }
  return p as StampPure;
};

/** Whether the compiled contract this code runs against has the stamp circuit. */
export const hasStampCircuit = (): boolean => {
  const p = pureCircuits as unknown as Partial<StampPure>;
  return typeof p.stampIndex === 'function';
};

/** The part of a deserialized ContractState that stampLiveOn reads. */
export interface OperationsView {
  operation(name: string): { verifierKey?: Uint8Array | null } | undefined | null;
}

/**
 * Whether the deployed contract has a verifier key for 'stamp', i.e. whether a stamp call can land.
 * The local build having the circuit (hasStampCircuit) is not enough: before the maintenance update
 * the node refuses the call ("Operation 'stamp' is undefined"). Pass the ContractState a ledger read
 * already deserialized. Offer the Stamp button only when hasStampCircuit() && stampLiveOn(cs).
 */
export const stampLiveOn = (cs: OperationsView): boolean => (cs.operation('stamp')?.verifierKey?.length ?? 0) > 0;

/**
 * The 8 cells every stamp stores: pad(32, "cleave:stamp:v1") then seven zero cells, the value of
 * the contract's stampMark() (the tests check they agree).
 */
export const STAMP_MARK: readonly Uint8Array[] = Object.freeze(
  Array.from({ length: 8 }, (_, i) => {
    const cell = new Uint8Array(32);
    if (i === 0) cell.set(new TextEncoder().encode(STAMP_LABEL));
    return cell;
  }),
);
/** STAMP_MARK as one hex string (512 chars): the cells concatenated, as ledger snapshots store a note's value. */
export const STAMP_MARK_HEX: string = STAMP_MARK.map(toHex).join('');

/** Whether a value in the notes map is a stamp's marker rather than a note's ciphertext. */
export const isStampValue = (cells: readonly Uint8Array[]): boolean =>
  cells.length === STAMP_MARK.length && cells.every((c, i) => bytesEqual(c, STAMP_MARK[i]!));

/** The same test on a hex-encoded value (the 8 cells concatenated). */
export const isStampHex = (cellsHex: string): boolean => cellsHex.toLowerCase() === STAMP_MARK_HEX;

/**
 * A standalone ArrayBuffer copy, which Web Crypto accepts under every TS lib setting. `new Uint8Array(u)`
 * copies exactly u's bytes, even when u is a view into a larger buffer (as a Node Buffer often is).
 */
const ab = (u: Uint8Array): ArrayBuffer => new Uint8Array(u).buffer as ArrayBuffer;

/** SHA-256 of a file's plaintext bytes: the digest a stamp commits to. */
export async function fileDigest(bytes: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', ab(bytes)));
}

function checkDigest(digest: Uint8Array): Uint8Array {
  if (!(digest instanceof Uint8Array) || digest.length !== DIGEST_BYTES) {
    throw new Error(`A stamp digest is ${DIGEST_BYTES} bytes (SHA-256)`);
  }
  // A plain copy: the compiled contract checks `buffer instanceof ArrayBuffer`, and a Node Buffer's
  // slice() would still be a view into a shared pool.
  return new Uint8Array(digest);
}

/** Parses a 64-char hex SHA-256 (as `sha256sum` prints it). */
export function digestFromHex(hex: string): Uint8Array {
  const h = hex.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(h)) throw new Error('A SHA-256 digest is 64 hex characters');
  return Uint8Array.from({ length: DIGEST_BYTES }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));
}

/**
 * Where `author`'s stamp of the file with `digest` lives, for a pair: H(8, s, author, digest).
 * Give the pair secret `s`, or `sk` and the other member's public key.
 */
export function stampIndexOf(s: JubjubPoint, author: JubjubPoint, digest: Uint8Array): Uint8Array;
export function stampIndexOf(sk: bigint, them: JubjubPoint, author: JubjubPoint, digest: Uint8Array): Uint8Array;
export function stampIndexOf(
  a: JubjubPoint | bigint,
  b: JubjubPoint,
  c: JubjubPoint | Uint8Array,
  d?: Uint8Array,
): Uint8Array {
  if (typeof a === 'bigint') {
    if (d === undefined) throw new Error('stampIndexOf(sk, them, author, digest) needs a digest');
    return stampPure().stampIndex(pairSecret(a, b), c as JubjubPoint, checkDigest(d));
  }
  return stampPure().stampIndex(a, b, checkDigest(c as Uint8Array));
}

/** stampIndexOf as hex, for ledger snapshots keyed by hex. */
export const stampKeyHex = (sk: bigint, them: JubjubPoint, author: JubjubPoint, digest: Uint8Array): string =>
  toHex(stampIndexOf(sk, them, author, digest));

/** The part of a ledger a stamp check reads. A decoded Ledger fits. */
export type NotesView = Pick<Ledger, 'notes'>;

/**
 * Whether `author` stamped the file with `digest` for the pair `sk`'s owner shares with `them`.
 * `author` is either member of the pair; only those two can compute this.
 */
export function isStamped(ledger: NotesView, sk: bigint, them: JubjubPoint, author: JubjubPoint, digest: Uint8Array): boolean {
  const i = stampIndexOf(sk, them, author, digest);
  return ledger.notes.member(i) && isStampValue(ledger.notes.lookup(i));
}

/** Both sides' stamps of one file for the pair: did I stamp it, did they. */
export const pairStamps = (ledger: NotesView, sk: bigint, them: JubjubPoint, digest: Uint8Array): { mine: boolean; theirs: boolean } => ({
  mine: isStamped(ledger, sk, them, publicKey(sk), digest),
  theirs: isStamped(ledger, sk, them, them, digest),
});

/** Why stamp(digest) would be refused for this pair right now, or null if it would go through. */
export function stampProblem(ledger: Pick<Ledger, 'notes' | 'matches'>, sk: bigint, them: JubjubPoint, digest: Uint8Array): 'not-matched' | 'already-stamped' | null {
  // The same check the circuit makes: the pair's match id is on the ledger.
  if (!ledger.matches.member(pureCircuits.matchId(pairSecret(sk, them)))) return 'not-matched';
  if (ledger.notes.member(stampIndexOf(sk, them, publicKey(sk), digest))) return 'already-stamped';
  return null;
}

/**
 * Private state for `stamp(digest)` to a member we matched with. Like leaveNote, only `them`
 * and the key matter; the digest goes in as the circuit's argument and stays private.
 */
export function prepareStamp(ps: CleavePrivateState, them: JubjubPoint): CleavePrivateState {
  if (ps.secretKey === undefined) throw new Error('No member key in private state');
  return { ...ps, call: { target: them, ephemeral: 1n, slot: 0, incoming: padIncoming([]) } };
}

/** The circuit arguments for stamp(): just the digest, as a fresh Bytes<32>. */
export const stampArgs = (digest: Uint8Array): [Uint8Array] => [checkDigest(digest)];

/** How many entries of the notes map are notes and how many are stamps. */
export function noteCounts(ledger: NotesView): { notes: number; stamps: number } {
  let notes = 0;
  let stamps = 0;
  for (const [, v] of ledger.notes) {
    if (isStampValue(v)) stamps++;
    else notes++;
  }
  return { notes, stamps };
}

/**
 * The first block height in [from, to] whose state holds `index`, by binary search; undefined if
 * the entry isn't there at `to`. No circuit removes entries from the notes map, so presence only
 * grows with height. `readAt` returns the ledger as of a block, or null only when there is no contract
 * state at that height (before the deploy). A read that fails must throw, never return null: a failure
 * taken for "not there yet" would steer the search to a later block and date the stamp wrongly. Any
 * error from `readAt` rejects the whole search. Browser-safe: pass a reader built on any PublicDataProvider.
 *
 * Privacy: the ~log2(to - from) reads converge on the stamp's block, and that block's stamp call
 * names its match, so whoever serves `readAt` (the public indexer, normally) learns which stamp,
 * and so which match, this client is checking. A client that must not reveal that should date a
 * stamp from its own feed (the block where it first saw the key) instead.
 */
export async function firstBlockWith(
  readAt: (height: number) => Promise<NotesView | null>,
  index: Uint8Array,
  from: number,
  to: number,
): Promise<number | undefined> {
  const has = async (h: number): Promise<boolean> => {
    const l = await readAt(h);
    return l !== null && l.notes.member(index);
  };
  if (!(await has(to))) return undefined;
  let lo = from;
  let hi = to;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (await has(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/**
 * A block's time from the indexer's GraphQL endpoint (the `indexer` URL in the network config), or
 * undefined if it can't be read. With firstBlockWith it dates a stamp (and shows the indexer which
 * block is of interest: see firstBlockWith). Browser-safe: plain fetch.
 */
export async function blockTime(indexerHttpUrl: string, height: number): Promise<Date | undefined> {
  if (!Number.isSafeInteger(height) || height < 0) return undefined;
  try {
    const res = await fetch(indexerHttpUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: `{ block(offset: { height: ${height} }) { timestamp } }` }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!res.ok) return undefined;
    const ts = ((await res.json()) as { data?: { block?: { timestamp?: number } | null } }).data?.block?.timestamp;
    return typeof ts === 'number' ? new Date(ts) : undefined;
  } catch {
    return undefined;
  }
}
