// Reading the Midnight Preview indexer's GraphQL answers: no network, no WASM, no DOM, so the root tests run it in
// Node and the light pages can import it. ledger.ts does the fetching and the decoding.
// SPDX-License-Identifier: Apache-2.0

/** One contract action as the indexer lists it (newest first): a circuit call, the deploy, or a maintenance update. */
export interface IndexerAction {
  kind: 'call' | 'deploy' | 'update';
  /** The circuit a call ran ("signal", "stamp"...). */
  entryPoint?: string;
  block: number;
  /** The block's time, ms since the epoch. */
  at: number;
  /** The transaction hash, hex. */
  tx: string;
}

/** A GraphQL answer's `data`, or an error naming the first problem. GraphQL reports failures with HTTP 200. */
export function graphqlData<T>(j: unknown): T {
  const r = (j ?? {}) as { data?: T | null; errors?: { message?: unknown }[] };
  if (Array.isArray(r.errors) && r.errors.length) {
    const m = r.errors.map((e) => (typeof e?.message === 'string' ? e.message : '')).find(Boolean);
    throw new Error(`indexer error: ${m ?? 'unknown'}`);
  }
  if (r.data === undefined || r.data === null) throw new Error('indexer error: no data');
  return r.data;
}

/**
 * The contract's state at a height, as hex, from `{ contract(address, offset) { state } }`. null only when the indexer
 * says, without an error, that there is no contract there (`contract: null`: a height before the deploy). Anything
 * else that isn't a state (errors, a missing field, a malformed answer) throws, so a search over heights never
 * mistakes a failed read for "not there yet" and settles on a wrong block.
 */
export function stateAtHeight(j: unknown): string | null {
  const d = graphqlData<{ contract?: { state?: unknown } | null }>(j);
  if (d.contract === null) return null;
  const hex = d.contract?.state;
  if (typeof hex !== 'string' || !/^[0-9a-f]*$/i.test(hex) || hex.length === 0 || hex.length % 2) throw new Error('indexer error: malformed contract state');
  return hex;
}

/** The actions in an answer's `actions { __typename ... on ContractCall { entryPoint } transaction { hash block { height timestamp } } }`. Malformed rows are skipped. */
export function parseActions(raw: unknown): IndexerAction[] {
  if (!Array.isArray(raw)) return [];
  const out: IndexerAction[] = [];
  for (const a of raw as { __typename?: unknown; entryPoint?: unknown; transaction?: { hash?: unknown; block?: { height?: unknown; timestamp?: unknown } } }[]) {
    const b = a?.transaction?.block;
    const tx = a?.transaction?.hash;
    if (!Number.isSafeInteger(b?.height) || typeof tx !== 'string') continue;
    const kind = a.__typename === 'ContractCall' ? 'call' : a.__typename === 'ContractDeploy' ? 'deploy' : a.__typename === 'ContractUpdate' ? 'update' : undefined;
    if (!kind) continue;
    out.push({
      kind,
      ...(kind === 'call' && typeof a.entryPoint === 'string' ? { entryPoint: a.entryPoint } : {}),
      block: b!.height as number,
      at: Number.isSafeInteger(b?.timestamp) ? (b!.timestamp as number) : 0,
      tx,
    });
  }
  return out;
}
