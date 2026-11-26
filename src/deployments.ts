// deployments/<network>.json: the public record of a Mutual deployment.
// It holds addresses, transactions, handles and public keys only, never secrets.
// SPDX-License-Identifier: Apache-2.0
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { CallRecord } from './session.js';

export type MemberRecord = { handle: string; publicKey: { x: string; y: string }; admitTx?: string };

export type DeploymentFile = {
  network: string;
  networkId: string;
  contract?: {
    address: string;
    txId: string;
    txHash: string;
    blockHeight: number;
    blockHash: string;
    deployer: string;
    deployedAt: string;
    deployMs: number;
  };
  members: MemberRecord[];
  e2e?: {
    runAt: string;
    steps: (CallRecord & { note?: string })[];
    checks: { name: string; ok: boolean; detail?: string }[];
  };
};

const file = (network: string) => fileURLToPath(new URL(`../deployments/${network}.json`, import.meta.url));

export function readDeployment(network: string, networkId: string): DeploymentFile {
  const f = file(network);
  return existsSync(f)
    ? (JSON.parse(readFileSync(f, 'utf8')) as DeploymentFile)
    : { network, networkId, members: [] };
}

export function writeDeployment(d: DeploymentFile): string {
  const f = file(d.network);
  mkdirSync(fileURLToPath(new URL('../deployments/', import.meta.url)), { recursive: true });
  writeFileSync(f, `${JSON.stringify(d, null, 2)}\n`);
  return f;
}

export const hexPoint = (p: { x: bigint; y: bigint }) => ({ x: `0x${p.x.toString(16)}`, y: `0x${p.y.toString(16)}` });
