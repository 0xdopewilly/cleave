// Reads Mutual's public ledger from the Midnight Preview indexer: one GraphQL
// query for the contract state, deserialised with the onchain runtime and
// decoded with the compiled contract's own `ledger()`. It only reads
// aggregates. This module loads lazily, so the WASM runtime stays off the
// landing page's critical path.
import { ContractState } from '@midnightntwrk/onchain-runtime-v4';
import { ledger, type Ledger } from '../../../contract/managed/cleave/contract/index.js';
import deployment from '../../../deployments/preview.json';
import room from '../../../deployments/preview-room.json';
import { installStatsReader, type LedgerStats } from '../lib/stats';

export const PREVIEW = {
  indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
  address: deployment.contract.address as string,
  deployBlock: deployment.contract.blockHeight as number,
};

const QUERY = 'query($a: HexEncoded!){ contract(address:$a){ state } block { height } }';
// The same read, plus the block of the contract's latest action, resolved with the state it produced (no targeted query:
// every reader of the room sees the same answer).
const QUERY_LAST =
  'query($a: HexEncoded!){ contract(address:$a){ state stateAt { height } actions(limit: 1) { __typename transaction { block { height timestamp } } } } block { height } }';
const QUERY_AT = 'query($a: HexEncoded!, $o: BlockOffset){ contract(address:$a, offset:$o){ state } }';

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function readLedger(): Promise<{ ledger: Ledger; block: number }> {
  return readLedgerAt(PREVIEW.address);
}

/** The contract action the state was read at: its block, that block's time (ms), and whether it was a circuit call. */
export interface LastAction {
  block: number;
  at: number;
  call: boolean;
}

/**
 * Decodes any Mutual contract's public ledger on Preview, for example the open room. `state` is the whole
 * contract state, for what the ledger doesn't hold (which circuits the contract has: see stampLiveOn).
 * With `withLast`, `last` is the action that produced this state, when the indexer's answer agrees on it
 * (its block is the block the state is as of); otherwise it is left out.
 */
export async function readLedgerAt(
  address: string,
  withLast = false,
): Promise<{ ledger: Ledger; block: number; state: ContractState; last?: LastAction }> {
  const r = await fetch(PREVIEW.indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: withLast ? QUERY_LAST : QUERY, variables: { a: address } }),
  });
  if (!r.ok) throw new Error(`indexer ${r.status}`);
  type Action = { __typename?: string; transaction?: { block?: { height?: number; timestamp?: number } } };
  const j = (await r.json()) as {
    data?: { contract?: { state: string; stateAt?: { height?: number }; actions?: Action[] }; block?: { height: number } };
    errors?: unknown;
  };
  const c = j.data?.contract;
  const hex = c?.state;
  if (!hex) throw new Error('contract not found on Preview');
  const cs = ContractState.deserialize(fromHex(hex));
  const a = c.actions?.[0];
  const ab = a?.transaction?.block;
  const last =
    withLast && typeof ab?.height === 'number' && typeof ab.timestamp === 'number' && ab.height === c.stateAt?.height
      ? { block: ab.height, at: ab.timestamp, call: a?.__typename === 'ContractCall' }
      : undefined;
  return { ledger: ledger(cs.data), block: j.data?.block?.height ?? 0, state: cs, ...(last ? { last } : {}) };
}

/**
 * The contract's public ledger as of block `height`, or null if the indexer has no state for it there.
 * Dating a stamp needs this (firstBlockWith), and it shows the indexer which blocks are of interest, so
 * it runs only when the person asks.
 */
export async function readLedgerAtHeight(address: string, height: number): Promise<Ledger | null> {
  const r = await fetch(PREVIEW.indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY_AT, variables: { a: address, o: { height } } }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!r.ok) throw new Error(`indexer ${r.status}`);
  const j = (await r.json()) as { data?: { contract?: { state: string } | null } };
  const hex = j.data?.contract?.state;
  return hex ? ledger(ContractState.deserialize(fromHex(hex)).data) : null;
}

/** The landing board counts the open room, which is where new moves land. */
export async function readStats(): Promise<LedgerStats> {
  const { ledger: l, block } = await readLedgerAt(room.contract.address as string);
  return { members: Number(l.memberCount), signals: Number(l.signalCount), matches: Number(l.matchCount), block };
}

export async function ensureStatsReader(): Promise<void> {
  installStatsReader(readStats);
}
