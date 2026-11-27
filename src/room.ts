// Node helpers for the open demo room: member keys, the public record, and
// one member client's sync step (respond/confirm until nothing is left).
// SPDX-License-Identifier: Apache-2.0
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ensureSecret, secret } from './env.js';
import { ROOM_LABEL } from './room-public.js';
import { randomScalar, pendingActions, prepareConfirm, prepareRespond } from './cleave.js';
import type { Profile } from './profile.js';
import { call, loadOutgoing, readLedger, saveOutgoing, type CallRecord, type Session } from './session.js';
import type { CleavePrivateState, OutgoingSignal } from '../contract/witnesses.js';

/** A room member's Jubjub secret, created on first use in .env.<network> (gitignored). */
export const roomMemberKey = (handle: string): bigint =>
  BigInt(
    `0x${ensureSecret(
      `MUTUAL_ROOM_${handle.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_SK`,
      () => randomScalar().toString(16),
      `Cleave open-room member ${handle} (Jubjub secret scalar)`,
    )}`,
  );

/** Whether this machine holds a key for `handle`, without creating one. */
export const hasRoomMemberKey = (handle: string): boolean =>
  secret(`MUTUAL_ROOM_${handle.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_SK`) !== undefined;

export type RoomStep = CallRecord & { note?: string };

export type RoomFile = {
  network: string;
  networkId: string;
  kind: 'open-room';
  adminSecret: { derivation: string; note: string };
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
  /** v2 members carry their public profile; v1 records had role/org. */
  members: { handle: string; profile?: Profile; role?: string; org?: string; publicKey: { x: string; y: string }; admitTx?: string }[];
  seeds: RoomStep[];
  acts: RoomStep[];
};

const roomFile = fileURLToPath(new URL('../deployments/preview-room.json', import.meta.url));

export function readRoom(networkId: string): RoomFile {
  if (existsSync(roomFile)) return JSON.parse(readFileSync(roomFile, 'utf8')) as RoomFile;
  return {
    network: 'preview',
    networkId,
    kind: 'open-room',
    adminSecret: {
      derivation: `sha256(utf8("${ROOM_LABEL}"))`,
      note: 'Public on purpose. Anyone can admit themselves to this one demo room. Real rooms keep the operator secret private.',
    },
    members: [],
    seeds: [],
    acts: [],
  };
}

export function writeRoom(r: RoomFile): void {
  writeFileSync(roomFile, `${JSON.stringify(r, null, 2)}\n`);
}

/** A member's private state: their key plus the outgoing signals saved between runs. */
export function memberState(address: string, handle: string): CleavePrivateState {
  return { secretKey: roomMemberKey(handle), outgoing: loadOutgoing(address)[handle] ?? [] };
}

export function rememberOutgoing(address: string, handle: string, sigs: readonly OutgoingSignal[]): void {
  saveOutgoing(address, handle, sigs);
}

/** What `handle`'s client does when it comes online: confirm answered signals and answer new entries, until nothing is left. */
export async function syncMember(s: Session, address: string, handle: string, note = 'sync'): Promise<RoomStep[]> {
  const done: RoomStep[] = [];
  for (let round = 0; round < 10; round++) {
    const l = await readLedger(s, address);
    const ps = memberState(address, handle);
    const todo = pendingActions(l, ps);
    if (todo.length === 0) break;
    const a = todo[0]!;
    if (a.kind === 'confirm') {
      done.push({ ...(await call(s, address, handle, 'confirm', prepareConfirm(ps, a.sig))), note: `${note}: ${handle} confirms` });
    } else {
      done.push({ ...(await call(s, address, handle, 'respond', prepareRespond(ps, l, a.sig))), note: `${note}: ${handle} answers ${a.count} entr${a.count === 1 ? 'y' : 'ies'}` });
    }
  }
  return done;
}
