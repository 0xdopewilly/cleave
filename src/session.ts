// A Node session for Mutual's scripts: the deployer wallet, the providers, and
// helpers to deploy, read the ledger and call circuits with timings.
// Provider wiring follows midnight-examples/examples/{hello-world,voting}/src/providers.ts
// (Copyright (C) Midnight Foundation, Apache-2.0).
// SPDX-License-Identifier: Apache-2.0
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import pino from 'pino';
import { deployContract, submitCallTx } from '@midnight-ntwrk/midnight-js-contracts';
import { ContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { httpClientProofProvider } from '@midnight-ntwrk/midnight-js-http-client-proof-provider';
import { NodeZkConfigProvider } from '@midnight-ntwrk/midnight-js-node-zk-config-provider';
import { levelPrivateStateProvider } from '@midnight-ntwrk/midnight-js-level-private-state-provider';
import { validatePassword } from '@midnight-ntwrk/midnight-js-utils';
import type {
  ContractStateRead,
  MidnightProviders,
  ProofProvider,
} from '@midnight-ntwrk/midnight-js-types';
import type { EnvironmentConfiguration } from '@midnight-ntwrk/testkit-js';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { getConfig, type NetworkConfig } from './config.js';
import { ensureSecret, loadEnv, network, requireSecret } from './env.js';
import { buildWalletFromSeed, syncWallet, waitForFunding, type MidnightWalletProvider } from './wallet.js';
import { ledger, type Ledger } from '../contract/index.js';
import { CompiledCleaveContract, zkConfigPath, type CleaveCircuitId } from '../contract/compiled.js';
import type { CleavePrivateState, OutgoingSignal } from '../contract/witnesses.js';

// GraphQL subscriptions in Node.js need a global WebSocket.
// @ts-expect-error assigning the ws implementation for apollo
globalThis.WebSocket = WebSocket;

export const logger = pino({
  level: process.env['LOG_LEVEL'] ?? 'info',
  transport: { target: 'pino-pretty', options: { ignore: 'pid,hostname', translateTime: 'HH:MM:ss' } },
});

const TX_TTL_SECONDS = Number(process.env['MIDNIGHT_TX_TTL_SECONDS'] ?? 3600);
const STATE_DIR = fileURLToPath(new URL('../.mutual-state/', import.meta.url));

export type MutualProviders = MidnightProviders<any>;

/** One proof the proof server produced, for the timing report. */
export type ProofTiming = { ms: number; retries: number };

/** A proof provider that times each proof and retries the proof server's 429 (queue full). */
function timedProofProvider(base: ProofProvider, timings: ProofTiming[]): ProofProvider {
  return {
    supportedEras: base.supportedEras,
    async proveTx(tx, cfg) {
      for (let attempt = 0; ; attempt++) {
        const t0 = performance.now();
        try {
          const proven = await base.proveTx(tx, cfg);
          timings.push({ ms: Math.round(performance.now() - t0), retries: attempt });
          return proven;
        } catch (err) {
          const msg = err instanceof Error ? `${err.message} ${String((err as { cause?: unknown }).cause ?? '')}` : String(err);
          if (attempt < 6 && /\b429\b|Too Many Requests|job capacity/i.test(msg)) {
            const wait = 2_000 * 2 ** attempt;
            logger.warn(`Proof server busy (429); retrying in ${wait / 1000}s`);
            await new Promise((r) => setTimeout(r, wait));
            continue;
          }
          throw err;
        }
      }
    },
  } as ProofProvider;
}

/** A private-state password that passes the store's policy. */
function strongPassword(): string {
  for (;;) {
    const p = `Mu-${randomBytes(18).toString('base64url')}!7`;
    try {
      validatePassword(p);
      return p;
    } catch {
      // A random draw can hit a run like "abcd"; draw again.
    }
  }
}

export function ledgerState(read: ContractStateRead | null) {
  if (read === null) throw new Error('contract state not found');
  if (read.contractState.era !== 'v9') throw new Error('expected a ledger 9 contract state');
  return read.contractState.deserialize({ v9: ContractState }).data;
}

export type Session = {
  config: NetworkConfig;
  wallet: MidnightWalletProvider;
  providers: MutualProviders;
  proofTimings: ProofTiming[];
  stop: () => Promise<void>;
};

/** Build, start, sync and fund-check the deployer wallet, then build providers. */
export async function openSession(opts: { fund?: boolean } = {}): Promise<Session> {
  loadEnv();
  const config = getConfig(network);
  const envConfig: EnvironmentConfiguration = { walletNetworkId: config.networkId, ...config };
  const seed = requireSecret(`MIDNIGHT_${network.toUpperCase()}_DEPLOYER_SEED`);
  const password = ensureSecret('MUTUAL_STATE_PASSWORD', strongPassword, 'Encrypts .mutual-state/level (private state + contract signing key).');

  const wallet = await buildWalletFromSeed(logger, envConfig, seed);
  await wallet.start(false);
  const syncTimeout = Number(process.env['MIDNIGHT_SYNC_TIMEOUT_MS'] ?? 90 * 60_000);
  await syncWallet(logger, wallet.wallet, syncTimeout);
  if (opts.fund !== false) {
    await waitForFunding(logger, wallet.wallet, wallet.unshieldedKeystore, envConfig, { label: 'deployer' });
  }

  const zkConfigProvider = new NodeZkConfigProvider<CleaveCircuitId>(zkConfigPath);
  const proofTimings: ProofTiming[] = [];
  mkdirSync(`${STATE_DIR}level`, { recursive: true, mode: 0o700 });
  const providers: MutualProviders = {
    privateStateProvider: levelPrivateStateProvider({
      midnightDbName: `${STATE_DIR}level/${network}`,
      privateStateStoreName: 'mutual',
      privateStoragePasswordProvider: () => password,
      accountId: wallet.getCoinPublicKey(),
    }),
    publicDataProvider: indexerPublicDataProvider(config.indexer, config.indexerWS),
    zkConfigProvider,
    proofProvider: timedProofProvider(httpClientProofProvider(config.proofServer, zkConfigProvider), proofTimings),
    walletProvider: wallet,
    midnightProvider: wallet,
    config: { networkId: config.networkId, ttlSeconds: TX_TTL_SECONDS },
  };
  return {
    config,
    wallet,
    providers,
    proofTimings,
    stop: async () => {
      await wallet.stop().catch((err: unknown) => logger.warn(`wallet stop failed: ${String(err)}`));
    },
  };
}

export async function readLedger(s: Session, address: string): Promise<Ledger> {
  return ledger(ledgerState(await s.providers.publicDataProvider.queryContractState(address)));
}

export async function deployMutual(s: Session, adminSecret: Uint8Array) {
  const deployed = await deployContract(s.providers, {
    compiledContract: CompiledCleaveContract,
    privateStateId: 'admin',
    initialPrivateState: { adminSecret, outgoing: [] } satisfies CleavePrivateState,
  } as never);
  return (deployed as { deployTxData: { public: Record<string, unknown> } }).deployTxData.public as {
    contractAddress: string;
    txId: string;
    txHash: string;
    blockHeight: number;
    blockHash: string;
  };
}

export type CallRecord = {
  circuit: CleaveCircuitId;
  as: string;
  txId: string;
  txHash: string;
  blockHeight: number;
  provingMs: number;
  totalMs: number;
};

/**
 * Run `circuit` as `as` with private state `ps`, and return the tx and timings.
 * The state is written to the private-state store under `as` first, so the
 * witnesses read it, exactly as the browser will do per member.
 */
export async function call(
  s: Session,
  address: string,
  as: string,
  circuit: CleaveCircuitId,
  ps: CleavePrivateState,
  args: unknown[] = [],
): Promise<CallRecord> {
  await s.providers.privateStateProvider.forContract(address as never).set(as, ps);
  const before = s.proofTimings.length;
  const t0 = performance.now();
  const res = (await submitCallTx(s.providers, {
    compiledContract: CompiledCleaveContract,
    contractAddress: address,
    privateStateId: as,
    circuitId: circuit,
    args,
  } as never)) as { public: { txId: string; txHash: string; blockHeight: number } };
  const totalMs = Math.round(performance.now() - t0);
  const provingMs = s.proofTimings.slice(before).reduce((a, t) => a + t.ms, 0);
  const rec: CallRecord = {
    circuit,
    as,
    txId: res.public.txId,
    txHash: res.public.txHash,
    blockHeight: res.public.blockHeight,
    provingMs,
    totalMs,
  };
  logger.info(`${as}: ${circuit} in block ${rec.blockHeight} (proof ${provingMs} ms, total ${totalMs} ms) tx ${rec.txHash}`);
  return rec;
}

// ---- members' private state between runs -----------------------------------
// The member secret keys stay in .env.<network>; the outgoing signals (with
// their ephemeral scalars, needed for respond/confirm) are kept in the
// gitignored .mutual-state/<network>-members.json. Bigints are hex strings.

type Stored = Record<string, { target: { x: string; y: string }; ephemeral: string; slot: number }[]>;
const membersFile = `${STATE_DIR}${network}-members.json`;

export function loadOutgoing(address: string): Record<string, OutgoingSignal[]> {
  if (!existsSync(membersFile)) return {};
  const all = JSON.parse(readFileSync(membersFile, 'utf8')) as Record<string, Stored>;
  const mine = all[address] ?? {};
  return Object.fromEntries(
    Object.entries(mine).map(([h, sigs]) => [
      h,
      sigs.map((g) => ({
        target: { x: BigInt(g.target.x), y: BigInt(g.target.y) } as JubjubPoint,
        ephemeral: BigInt(g.ephemeral),
        slot: g.slot,
      })),
    ]),
  );
}

export function saveOutgoing(address: string, handle: string, sigs: readonly OutgoingSignal[]): void {
  const all: Record<string, Stored> = existsSync(membersFile) ? JSON.parse(readFileSync(membersFile, 'utf8')) : {};
  all[address] = all[address] ?? {};
  all[address]![handle] = sigs.map((g) => ({
    target: { x: `0x${g.target.x.toString(16)}`, y: `0x${g.target.y.toString(16)}` },
    ephemeral: `0x${g.ephemeral.toString(16)}`,
    slot: g.slot,
  }));
  mkdirSync(dirname(membersFile), { recursive: true, mode: 0o700 });
  writeFileSync(`${membersFile}.tmp`, JSON.stringify(all, null, 2), { mode: 0o600 });
  renameSync(`${membersFile}.tmp`, membersFile);
}
