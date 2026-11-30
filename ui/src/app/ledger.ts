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
import { graphqlData, parseActions, stateAtHeight, type IndexerAction } from './indexer';

export const PREVIEW = {
  indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
  address: deployment.contract.address as string,
  deployBlock: deployment.contract.blockHeight as number,
};

const QUERY = 'query($a: HexEncoded!){ contract(address:$a){ state } block { height } }';
// The same read, plus the contract's latest actions (newest first), resolved with the state they produced (no targeted
// query: every reader of the room sees the same answer). The first is the action this state is as of.
const QUERY_LAST =
  'query($a: HexEncoded!, $n: Int){ contract(address:$a){ state stateAt { height } actions(limit: $n) { __typename ... on ContractCall { entryPoint } transaction { hash block { height timestamp } } } } block { height } }';
const QUERY_AT = 'query($a: HexEncoded!, $o: BlockOffset){ contract(address:$a, offset:$o){ state } }';
/** A read that hangs is a failed read: the poll moves on, and a person sees the page is stale instead of waiting forever. */
const READ_TIMEOUT_MS = 20_000;

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function post(body: unknown, timeoutMs: number): Promise<unknown> {
  const r = await fetch(PREVIEW.indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`indexer ${r.status}`);
  return r.json();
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

export type { IndexerAction };

/**
 * Decodes any Mutual contract's public ledger on Preview, for example the open room. `state` is the whole
 * contract state, for what the ledger doesn't hold (which circuits the contract has: see stampLiveOn).
 * `block` is the chain's tip; `stateAt` is the block the state is as of (its latest action), which is the
 * block a move in it landed in. With `withLast`, `last` is the action that produced this state, when the
 * indexer's answer agrees on it, and `actions` the latest `actions` (default 10) contract actions, newest first.
 * Every read has a time limit and a GraphQL error throws.
 */
export async function readLedgerAt(
  address: string,
  withLast = false,
  opts: { actions?: number; timeoutMs?: number } = {},
): Promise<{ ledger: Ledger; block: number; state: ContractState; stateAt?: number; last?: LastAction; actions?: IndexerAction[] }> {
  const j = await post(
    { query: withLast ? QUERY_LAST : QUERY, variables: withLast ? { a: address, n: Math.max(1, Math.min(opts.actions ?? 10, 50)) } : { a: address } },
    opts.timeoutMs ?? READ_TIMEOUT_MS,
  );
  const d = graphqlData<{ contract?: { state?: string; stateAt?: { height?: number }; actions?: unknown } | null; block?: { height: number } }>(j);
  const c = d.contract;
  const hex = c?.state;
  if (!hex) throw new Error('contract not found on Preview');
  const cs = ContractState.deserialize(fromHex(hex));
  const actions = withLast ? parseActions(c.actions) : undefined;
  const stateAt = typeof c.stateAt?.height === 'number' ? c.stateAt.height : undefined;
  const a = actions?.[0];
  const last = a && a.at > 0 && a.block === stateAt ? { block: a.block, at: a.at, call: a.kind === 'call' } : undefined;
  return {
    ledger: ledger(cs.data),
    block: d.block?.height ?? 0,
    state: cs,
    ...(stateAt !== undefined ? { stateAt } : {}),
    ...(last ? { last } : {}),
    ...(actions ? { actions } : {}),
  };
}

/**
 * The contract's public ledger as of block `height`, or null if the indexer says there is no contract there (a
 * height before the deploy). Dating a stamp needs this (firstBlockWith), and it shows the indexer which blocks are
 * of interest, so it runs only when the person asks. A failed read throws (see stateAtHeight): it is never "absent".
 */
export async function readLedgerAtHeight(address: string, height: number): Promise<Ledger | null> {
  const hex = stateAtHeight(await post({ query: QUERY_AT, variables: { a: address, o: { height } } }, 30_000));
  return hex === null ? null : ledger(ContractState.deserialize(fromHex(hex)).data);
}

/** The landing board counts the open room, which is where new moves land. */
export async function readStats(): Promise<LedgerStats> {
  const { ledger: l, block } = await readLedgerAt(room.contract.address as string);
  return { members: Number(l.memberCount), signals: Number(l.signalCount), matches: Number(l.matchCount), block };
}

export async function ensureStatsReader(): Promise<void> {
  installStatsReader(readStats);
}
