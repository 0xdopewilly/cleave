// Reads Mutual's public ledger from the Midnight Preview indexer: one GraphQL
// query for the contract state, deserialised with the onchain runtime and
// decoded with the compiled contract's own `ledger()`. It only reads
// aggregates. This module loads lazily, so the WASM runtime stays off the
// landing page's critical path.
import { ContractState } from '@midnightntwrk/onchain-runtime-v4';
import { ledger, type Ledger } from '../../../contract/managed/mutual/contract/index.js';
import deployment from '../../../deployments/preview.json';
import room from '../../../deployments/preview-room.json';
import { installStatsReader, type LedgerStats } from '../lib/stats';

export const PREVIEW = {
  indexer: 'https://indexer.preview.midnight.network/api/v4/graphql',
  address: deployment.contract.address as string,
  deployBlock: deployment.contract.blockHeight as number,
};

const QUERY = 'query($a: HexEncoded!){ contract(address:$a){ state } block { height } }';

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export async function readLedger(): Promise<{ ledger: Ledger; block: number }> {
  return readLedgerAt(PREVIEW.address);
}

/** Decodes any Mutual contract's public ledger on Preview, for example the open room. */
export async function readLedgerAt(address: string): Promise<{ ledger: Ledger; block: number }> {
  const r = await fetch(PREVIEW.indexer, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { a: address } }),
  });
  if (!r.ok) throw new Error(`indexer ${r.status}`);
  const j = (await r.json()) as { data?: { contract?: { state: string }; block?: { height: number } }; errors?: unknown };
  const hex = j.data?.contract?.state;
  if (!hex) throw new Error('contract not found on Preview');
  const cs = ContractState.deserialize(fromHex(hex));
  return { ledger: ledger(cs.data), block: j.data?.block?.height ?? 0 };
}

/** The landing board counts the open room, which is where new moves land. */
export async function readStats(): Promise<LedgerStats> {
  const { ledger: l, block } = await readLedgerAt(room.contract.address as string);
  return { members: Number(l.memberCount), signals: Number(l.signalCount), matches: Number(l.matchCount), block };
}

export async function ensureStatsReader(): Promise<void> {
  installStatsReader(readStats);
}
