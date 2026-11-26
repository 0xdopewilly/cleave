// Mutual: private inputs to the contract.
// SPDX-License-Identifier: Apache-2.0
//
// Each witness reads from the member's private state, which never leaves their
// device. The SDK (src/mutual.ts) fills in the per-call fields (target,
// ephemeral, slot, incoming) before each circuit call and records outgoing
// signals so that `respond` and `confirm` can find their ephemeral later.
//
// This file runs in the browser too, so don't import node:* here.
import type { JubjubPoint, WitnessContext } from '@midnight-ntwrk/compact-runtime';
import type { Ledger, Witnesses } from './managed/mutual/contract/index.js';

/** One signal this member sent. The ephemeral is needed to respond and to confirm. */
export interface OutgoingSignal {
  readonly target: JubjubPoint;
  readonly ephemeral: bigint;
  readonly slot: number;
}

export interface MutualPrivateState {
  /** The operator's secret. Only the admin's device has it. */
  readonly adminSecret?: Uint8Array;
  /** The member's Jubjub secret scalar. Its public key is ecMulGenerator(secretKey). */
  readonly secretKey?: bigint;
  /** Signals this member has sent, used later by respond/confirm. */
  readonly outgoing: readonly OutgoingSignal[];
  /** Inputs for the next call. The SDK sets them. */
  readonly call?: {
    readonly target: JubjubPoint;
    readonly ephemeral: bigint;
    readonly slot: number;
    readonly incoming: readonly JubjubPoint[];
  };
}

export const emptyPrivateState = (): MutualPrivateState => ({ outgoing: [] });

const need = <T>(v: T | undefined, what: string): T => {
  if (v === undefined) throw new Error(`Missing ${what} in private state`);
  return v;
};

export const witnesses: Witnesses<MutualPrivateState> = {
  adminSecret: ({ privateState }) => [privateState, need(privateState.adminSecret, 'admin secret')],
  secretKey: ({ privateState }) => [privateState, need(privateState.secretKey, 'secret key')],
  target: ({ privateState }) => [privateState, need(privateState.call, 'call inputs').target],
  ephemeral: ({ privateState }) => [privateState, need(privateState.call, 'call inputs').ephemeral],
  slot: ({ privateState }) => [privateState, BigInt(need(privateState.call, 'call inputs').slot)],
  incoming: ({ privateState }) => {
    const xs = need(privateState.call, 'call inputs').incoming;
    if (xs.length !== 4) throw new Error('incoming must hold exactly 4 points (pad with random points)');
    return [privateState, [...xs]];
  },
  // Looked up in the tree of the ledger state the circuit runs against, so it
  // always matches the root the circuit checks.
  memberPath: ({ privateState, ledger }: WitnessContext<Ledger, MutualPrivateState>, pk) => {
    const path = ledger.members.findPathForLeaf(pk);
    if (path === undefined) throw new Error('Not a member');
    return [privateState, path];
  },
};
