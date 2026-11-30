// The wallet half of the Live engine: Midnight.js, the Lace DApp connector, the wallet's proving provider and the
// indexer provider (with the ~10 MB ledger WASM behind them). It loads only when a wallet is found in this browser or
// Connect is pressed, so a phone watching the room (no Lace there) never downloads it. live.ts holds everything else.
//
// Wallet wiring follows midnight-examples/examples/leaderboard/ui
// (BrowserLeaderboardManager.ts, in-memory-private-state-provider.ts),
// Copyright (C) Midnight Foundation, Apache-2.0.
// SPDX-License-Identifier: Apache-2.0
import './polyfills';
import { submitCallTxAsync, TxFailedError } from '@midnight-ntwrk/midnight-js-contracts';
import { CompiledContract } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-js';
import { CostModel } from '@midnight-ntwrk/midnight-js-protocol/v9';
import { FetchZkConfigProvider } from '@midnight-ntwrk/midnight-js-fetch-zk-config-provider';
import { dappConnectorProofProvider, dappConnectorWalletProviders } from '@midnight-ntwrk/midnight-js-dapp-connector-proof-provider';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import type { ConnectedAPI } from '@midnight-ntwrk/dapp-connector-api';
import type { ProofProvider } from '@midnight-ntwrk/midnight-js-types';
import { Contract, witnesses, type CleavePrivateState } from '../../../../contract/index';
import type { CircuitName } from './types';

/** Fetches each circuit's keys once per session and keeps them, so proving never waits on a 12–24 MB download it already did. */
class CachedZk extends FetchZkConfigProvider<CircuitName> {
  private memo = new Map<string, Promise<unknown>>();
  private once<T>(key: string, load: () => Promise<T>): Promise<T> {
    let p = this.memo.get(key) as Promise<T> | undefined;
    if (!p) {
      p = load();
      this.memo.set(key, p);
      p.catch(() => this.memo.delete(key));
    }
    return p;
  }
  override getProverKey(c: CircuitName) {
    return this.once(`p:${c}`, () => super.getProverKey(c));
  }
  override getVerifierKey(c: CircuitName) {
    return this.once(`v:${c}`, () => super.getVerifierKey(c));
  }
  override getZKIR(c: CircuitName) {
    return this.once(`z:${c}`, () => super.getZKIR(c));
  }
  /** Downloads the next circuits' keys in the background, one at a time. */
  async warm(circuits: CircuitName[]) {
    for (const c of circuits) {
      try {
        await this.getZKIR(c);
        await this.getVerifierKey(c);
        await this.getProverKey(c);
      } catch {
        /* the real call will retry and report it */
      }
    }
  }
}

const CompiledMutual = CompiledContract.make('CleaveContract', Contract).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets('./managed/cleave'),
);

/** Private state lives in this tab's memory. The durable part (key and outgoing signals) is in localStorage (live.ts). */
function memoryPrivateStateProvider() {
  const states = new Map<string, Map<string, unknown>>();
  const keys = new Map<string, unknown>();
  const unsupported = (m: string) => async (): Promise<never> => {
    throw new Error(`${m} is not supported here`);
  };
  return {
    forContract(address: string) {
      const a = address.toLowerCase();
      const scoped = () => {
        let m = states.get(a);
        if (!m) states.set(a, (m = new Map()));
        return m;
      };
      return {
        contractAddress: a,
        set: async (id: string, s: unknown) => void scoped().set(id, s),
        get: async (id: string) => states.get(a)?.get(id) ?? null,
        remove: async (id: string) => void states.get(a)?.delete(id),
        clear: async () => void states.delete(a),
        exportPrivateStates: unsupported('exportPrivateStates'),
        importPrivateStates: unsupported('importPrivateStates'),
      };
    },
    clearAll: async () => states.clear(),
    setSigningKey: async (a: string, k: unknown) => void keys.set(a, k),
    getSigningKey: async (a: string) => keys.get(a) ?? null,
    removeSigningKey: async (a: string) => void keys.delete(a),
    clearSigningKeys: async () => keys.clear(),
    exportSigningKeys: unsupported('exportSigningKeys'),
    importSigningKeys: unsupported('importSigningKeys'),
  };
}

/** What the engine hears about a transaction's progress, for its status line and its error wording. */
export interface WalletHooks {
  /** Proving started (with the proof server's queue retried behind it). */
  onProve(): void;
  /** The proof is made; Lace's approval comes next. */
  onProved(): void;
  /** Lace's balancing window is about to open. */
  onApprove(): void;
  /** Lace was asked to submit. */
  onSending(): void;
  /** Lace's submitTransaction answered: the transaction reached the network. */
  onSubmitted(): void;
}

/** How a call ended: landed (with its block), or sent and still not seen after the wait (`pending`). */
export interface TxOutcome {
  txId?: string;
  txHash?: string;
  blockHeight?: number;
  blockTimestamp?: number;
  pending?: true;
}

export interface WalletSession {
  /** Downloads the circuits' keys ahead, in the background. */
  warm(circuits: CircuitName[]): Promise<void>;
  /**
   * Proves, balances (Lace), submits and waits up to `maxWaitMs` for the transaction to show on the indexer. After
   * submission nothing throws except the chain's own refusal (TxFailedError): a failed or timed-out wait resolves
   * `pending`, so the queue moves on and the next ledger read picks the transaction up when it lands.
   */
  submit(circuit: CircuitName, privateStateId: string, ps: CleavePrivateState, args: unknown[], maxWaitMs: number): Promise<TxOutcome>;
}

export interface SessionOptions {
  origin: string;
  zkTag: string;
  indexer: string;
  indexerWs: string;
  contractAddress: string;
  hooks: WalletHooks;
}

/** Retries the proof server's 429 (queue full) with backoff, and reports proving progress. */
function hookProofs(base: ProofProvider, hooks: WalletHooks): ProofProvider {
  return {
    supportedEras: (base as { supportedEras?: unknown }).supportedEras,
    proveTx: async (tx: unknown, cfg: unknown) => {
      hooks.onProve();
      for (let attempt = 0; ; attempt++) {
        try {
          const proven = await (base.proveTx as (t: unknown, c: unknown) => Promise<unknown>)(tx, cfg);
          hooks.onProved();
          return proven;
        } catch (e) {
          if (attempt < 4 && /\b429\b|Too Many Requests|job capacity/i.test(String((e as Error)?.message ?? e))) {
            await new Promise((r) => setTimeout(r, 2_000 * 2 ** attempt));
            continue;
          }
          throw e;
        }
      }
    },
  } as unknown as ProofProvider;
}

/** Wires Midnight.js to a connected Lace. */
export async function openSession(api: ConnectedAPI, o: SessionOptions): Promise<WalletSession> {
  // Keys live under a content hash, so a cached file from an older build can never be used.
  const zk = new CachedZk(`${o.origin}/zk/${o.zkTag}`, { fetchFunc: fetch.bind(globalThis) });
  const proof = await dappConnectorProofProvider(api, zk, CostModel.initialCostModel());
  // Watch the two calls that open Lace, so the status line can say "Approve in Lace" at the right moment, and
  // know when a transaction has reached the network (after that, an error must never say "nothing was sent").
  const watched = new Proxy(api, {
    get: (t, k, r) => {
      const v = Reflect.get(t, k, r) as unknown;
      if (typeof v !== 'function') return v;
      const fn = v as (...a: unknown[]) => Promise<unknown>;
      if (k === 'balanceUnsealedTransaction' || k === 'balanceSealedTransaction')
        return (...a: unknown[]) => {
          o.hooks.onApprove();
          return fn.apply(t, a);
        };
      if (k === 'submitTransaction')
        return (...a: unknown[]) => {
          o.hooks.onSending();
          return fn.apply(t, a).then((res) => {
            o.hooks.onSubmitted();
            return res;
          });
        };
      return fn.bind(t);
    },
  });
  const { walletProvider, midnightProvider } = await dappConnectorWalletProviders(watched);
  const privateStateProvider = memoryPrivateStateProvider();
  const publicDataProvider = indexerPublicDataProvider(o.indexer, o.indexerWs, WebSocket as unknown as Parameters<typeof indexerPublicDataProvider>[2]);
  const providers = {
    privateStateProvider,
    publicDataProvider,
    zkConfigProvider: zk,
    proofProvider: hookProofs(proof, o.hooks),
    walletProvider,
    midnightProvider,
    config: { networkId: 'preview', ttlSeconds: 3600 },
  };
  return {
    warm: (circuits) => zk.warm(circuits),
    async submit(circuit, privateStateId, ps, args, maxWaitMs) {
      await privateStateProvider.forContract(o.contractAddress).set(privateStateId, ps);
      const sub = (await submitCallTxAsync(providers as never, {
        compiledContract: CompiledMutual,
        contractAddress: o.contractAddress,
        privateStateId,
        circuitId: circuit,
        args,
      } as never)) as { txId: string };
      o.hooks.onSubmitted();
      let rec: { status: string; txHash: string; blockHeight: number; blockTimestamp: number };
      try {
        rec = (await publicDataProvider.watchForTxData(sub.txId as never, { maxWaitMs })) as unknown as typeof rec;
      } catch (e) {
        // Sent, and the wait ran out or the indexer failed through its retries: it may well land. Not an error.
        console.warn('[cleave] the transaction was sent; still waiting for it to show on the indexer', e);
        return { txId: sub.txId, pending: true };
      }
      if (rec.status !== 'SucceedEntirely')
        throw new TxFailedError('call', rec as never, { circuitId: circuit, contractAddress: o.contractAddress as never });
      return { txId: sub.txId, txHash: rec.txHash, blockHeight: rec.blockHeight, blockTimestamp: rec.blockTimestamp };
    },
  };
}
