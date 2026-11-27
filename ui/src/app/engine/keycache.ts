// Fast reads for the engines. Two costs dominate a render:
//   - every lookup into the decoded ledger is a query into the WASM state
//     (about 1.5 ms each, measured in Chrome), and
//   - every hash or Diffie-Hellman point is 0.5–1.3 ms.
// So the ledger is indexed into plain JS sets once per change (`snapshot`),
// and the per-key values (pair nullifiers, match ids, note indexes, profile
// keys, slot nullifiers, which inbox entries are ours) are computed once per
// key (`KeyCache`). They depend only on keys, never on ledger state.
// SPDX-License-Identifier: Apache-2.0
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { pureCircuits, type Ledger } from '../../../../contract/index';
import * as M from '../../../../src/cleave';
import { decodeProfile, emptyProfile, type Profile } from '../../../../src/profile';

/** The public ledger as plain JS: byte strings as hex. */
export interface Snap {
  directory: { handle: string; publicKey: JubjubPoint }[];
  /** inbox tag hex → the tag and its envelope point */
  inbox: Map<string, { tag: Uint8Array; e: JubjubPoint }>;
  spent: Set<string>;
  responses: Set<string>;
  matches: Set<string>;
  /** note index hex → ciphertext hex */
  notes: Map<string, string>;
  /** profile key hex → profile bytes hex */
  profiles: Map<string, string>;
  members: number;
  signals: number;
  matchCount: number;
}

const cellsHex = (cells: readonly Uint8Array[]) => cells.map(M.toHex).join('');

export type SnapPart = 'directory' | 'inbox' | 'spent' | 'responses' | 'matches' | 'notes' | 'profiles' | 'counts';

/**
 * Indexes the ledger. With `prev` and `parts`, only those parts are re-read and the rest are carried
 * over from `prev`: use it only when nothing else can have changed (see WRITES in sandbox.ts).
 */
export function snapshot(l: Ledger, prev?: Snap, parts?: readonly SnapPart[]): Snap {
  const read = (p: SnapPart) => !prev || !parts || parts.includes(p);
  const counts = read('counts');
  return {
    directory: read('directory') ? M.directory(l) : prev!.directory,
    inbox: read('inbox') ? new Map([...l.inbox].map(([tag, e]) => [M.toHex(tag), { tag, e }])) : prev!.inbox,
    spent: read('spent') ? new Set([...l.spent].map(M.toHex)) : prev!.spent,
    responses: read('responses') ? new Set([...l.responses].map(M.toHex)) : prev!.responses,
    matches: read('matches') ? new Set([...l.matches].map(M.toHex)) : prev!.matches,
    notes: read('notes') ? new Map([...l.notes].map(([k, v]) => [M.toHex(k), cellsHex(v)])) : prev!.notes,
    profiles: read('profiles') ? new Map([...l.profiles].map(([k, v]) => [M.toHex(k), cellsHex(v)])) : prev!.profiles,
    members: counts ? Number(l.memberCount) : prev!.members,
    signals: counts ? Number(l.signalCount) : prev!.signals,
    matchCount: counts ? Number(l.matchCount) : prev!.matchCount,
  };
}

const fromHex = (h: string): Uint8Array => Uint8Array.from({ length: h.length / 2 }, (_, i) => parseInt(h.slice(i * 2, i * 2 + 2), 16));

/**
 * `l` with spent, responses, matches and inbox answered from `s`. Only for the SDK's read-only scans
 * (pendingActions, prepareSignal, prepareRespond). `s` must be a snapshot of `l`. Never pass it to a circuit.
 */
export function fastLedger(l: Ledger, s: Snap): Ledger {
  const set = (xs: Set<string>) => ({
    member: (b: Uint8Array) => xs.has(M.toHex(b)),
    size: () => BigInt(xs.size),
    isEmpty: () => xs.size === 0,
    [Symbol.iterator]: () => [...xs].map(fromHex)[Symbol.iterator](),
  });
  const inbox = {
    member: (b: Uint8Array) => s.inbox.has(M.toHex(b)),
    lookup: (b: Uint8Array) => {
      const x = s.inbox.get(M.toHex(b));
      if (!x) throw new Error('No such inbox entry');
      return x.e;
    },
    size: () => BigInt(s.inbox.size),
    isEmpty: () => s.inbox.size === 0,
    [Symbol.iterator]: () => [...s.inbox.values()].map((x): [Uint8Array, JubjubPoint] => [x.tag, x.e])[Symbol.iterator](),
  };
  const over: Record<string, unknown> = { spent: set(s.spent), responses: set(s.responses), matches: set(s.matches), inbox };
  return new Proxy(l, { get: (t, k) => (typeof k === 'string' && k in over ? over[k] : Reflect.get(t, k, t)) });
}

/** A key this device holds: the secret scalar and its public point. */
export interface Me {
  sk: bigint;
  pk: JubjubPoint;
}

interface Pair {
  /** H(4, sk, them): on the ledger once we sealed for them. */
  nullifier: string;
  /** H(5, s): on the ledger once the pair matched. */
  matchId: string;
  /** H(6, s, me) and H(6, s, them): where each side's note lives. */
  mine: string;
  theirs: string;
}

export class KeyCache {
  private pairs = new Map<string, Pair>();
  private profileKeys = new Map<string, string>();
  private profiles = new Map<string, Profile>();
  private slotKeys = new Map<string, string[]>();
  private inbox = new Map<string, Map<string, boolean>>();

  private pair(me: Me, them: JubjubPoint): Pair {
    const k = `${M.pointKey(me.pk)}|${M.pointKey(them)}`;
    let p = this.pairs.get(k);
    if (!p) {
      const s = M.pairSecret(me.sk, them);
      p = {
        nullifier: M.toHex(pureCircuits.pairNullifier(me.sk, them)),
        matchId: M.toHex(pureCircuits.matchId(s)),
        mine: M.toHex(pureCircuits.noteIndex(s, me.pk)),
        theirs: M.toHex(pureCircuits.noteIndex(s, them)),
      };
      this.pairs.set(k, p);
    }
    return p;
  }

  /** Same as M.alreadySignalled. */
  sealed(s: Snap, me: Me, them: JubjubPoint): boolean {
    return s.spent.has(this.pair(me, them).nullifier);
  }

  /** Same as M.isMutual: we sealed for them and the pair's match id is on the ledger. */
  mutual(s: Snap, me: Me, them: JubjubPoint): boolean {
    const p = this.pair(me, them);
    return s.spent.has(p.nullifier) && s.matches.has(p.matchId);
  }

  /** Same as noteLeft: our note for the pair is on the ledger. */
  noteSent(s: Snap, me: Me, them: JubjubPoint): boolean {
    return s.notes.has(this.pair(me, them).mine);
  }

  /** Their note for the pair is on the ledger (it still needs decrypting). */
  noteIn(s: Snap, me: Me, them: JubjubPoint): boolean {
    return s.notes.has(this.pair(me, them).theirs);
  }

  /** The hex of H(7, pk), where pk's profile lives. */
  profileKey(pk: JubjubPoint): string {
    const k = M.pointKey(pk);
    let key = this.profileKeys.get(k);
    if (!key) this.profileKeys.set(k, (key = M.toHex(pureCircuits.profileKey(pk))));
    return key;
  }

  /** Same as profileOf. */
  profile(s: Snap, pk: JubjubPoint): Profile | undefined {
    const hex = s.profiles.get(this.profileKey(pk));
    if (hex === undefined) return undefined;
    let p = this.profiles.get(hex);
    if (!p) {
      const b = fromHex(hex);
      p = decodeProfile(Array.from({ length: 8 }, (_, i) => b.slice(i * 32, i * 32 + 32)));
      this.profiles.set(hex, p);
    }
    return { ...p, openTo: [...p.openTo] };
  }

  profileOrEmpty(s: Snap, pk: JubjubPoint): Profile {
    return this.profile(s, pk) ?? emptyProfile();
  }

  /** Same as M.slotsLeft. */
  slotsLeft(s: Snap, me: Me): number {
    const k = M.pointKey(me.pk);
    let keys = this.slotKeys.get(k);
    if (!keys) this.slotKeys.set(k, (keys = Array.from({ length: M.SLOTS }, (_, i) => M.toHex(pureCircuits.slotNullifier(me.sk, BigInt(i))))));
    return keys.filter((n) => !s.spent.has(n)).length;
  }

  /** Same as M.admirerCount. Inbox entries never change, so each is checked once per key. */
  admirers(s: Snap, me: Me): number {
    const k = M.pointKey(me.pk);
    let seen = this.inbox.get(k);
    if (!seen) this.inbox.set(k, (seen = new Map()));
    let n = 0;
    for (const [t, { tag, e }] of s.inbox) {
      let ours = seen.get(t);
      if (ours === undefined) seen.set(t, (ours = M.bytesEqual(pureCircuits.inboxTag(pureCircuits.dh(e, me.sk)), tag)));
      if (ours) n++;
    }
    return n;
  }
}
