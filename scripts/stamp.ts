// Stamps a file on chain for a match, or checks a stamp (see src/stamp.ts).
//   npm run stamp -- --as acme --for dappest --file offer.pdf            # acme stamps the file's SHA-256 for the pair (needs a match)
//   npm run stamp -- --as acme --for dappest --file offer.pdf --verify   # did either side stamp this file for the pair, and when?
//       [--author dappest]                                               # ...only that author; exit code 0 = stamped, 1 = not
//       [--no-date]                                                      # skip dating it (dating shows the indexer which stamp you check)
//   (--sha256 <hex> instead of --file uses a digest you already have)
// Both need one of the pair's own keys (--as, from .env.preview): only the pair can compute
// where a stamp lives. The file never leaves this machine, and its digest is never posted.
// A stamp says @as had this file for the pair at that block; it does not prove it was sent.
// --verify reads the indexer only: no wallet, no proof server, no transaction. Stamping checks
// the room on the indexer first (the stamp circuit is deployed, the pair is matched, not stamped
// yet) and opens the wallet only when there is something to send.
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';
import { indexerPublicDataProvider } from '@midnight-ntwrk/midnight-js-indexer-public-data-provider';
import { ContractState } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import type { JubjubPoint } from '@midnight-ntwrk/compact-runtime';
import { ledger, type Ledger } from '../contract/index.js';
import { expectedVk } from '../contract/managed/cleave/contract/index.js';
import { getConfig } from '../src/config.js';
import { loadEnv, network } from '../src/env.js';
import { directory, isMutual, publicKey, toHex } from '../src/cleave.js';
import { call, ledgerState, logger, openSession, readLedger } from '../src/session.js';
import { hasRoomMemberKey, memberState, readRoom, roomMemberKey, writeRoom } from '../src/room.js';
import {
  blockTime,
  digestFromHex,
  fileDigest,
  firstBlockWith,
  isStampValue,
  prepareStamp,
  stampArgs,
  stampIndexOf,
  stampLiveOn,
  stampProblem,
} from '../src/stamp.js';

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const need = (k: string) => {
  const v = opt(k);
  if (!v) throw new Error(`Missing --${k}. Usage: npm run stamp -- --as <handle> --for <handle> --file <path> [--verify [--author <handle>]]`);
  return v;
};

async function digestArg(): Promise<{ digest: Uint8Array; label: string }> {
  const hex = opt('sha256');
  if (hex) return { digest: digestFromHex(hex), label: 'the given digest' };
  const path = need('file');
  return { digest: await fileDigest(new Uint8Array(readFileSync(path))), label: basename(path) };
}

/** A pair member's key from .env.<network>. Never creates one: a stamp only means something under a member's real key. */
function memberKey(handle: string): bigint {
  if (!hasRoomMemberKey(handle)) {
    throw new Error(`This machine holds no key for @${handle}. A stamp is made or checked with one of the pair's own keys.`);
  }
  return roomMemberKey(handle);
}

const pick = (l: Ledger, handle: string): JubjubPoint => {
  const e = directory(l).find((d) => d.handle === handle);
  if (!e) throw new Error(`@${handle} is not in the room's directory.`);
  return e.publicKey;
};

const r = readRoom(getConfig(network).networkId);
const address = opt('address') ?? r.contract?.address;

/** The room's contract as of `height` (default: the tip), read from the indexer. */
async function readChain(pdp: ReturnType<typeof indexerPublicDataProvider>, height?: number) {
  const read = await pdp.queryContractState(address as never, height === undefined ? undefined : { type: 'blockHeight', blockHeight: height });
  if (read === null) return null;
  if (read.contractState.era !== 'v9') throw new Error(`Expected a ledger 9 contract state, got ${read.contractState.era}.`);
  const cs = read.contractState.deserialize({ v9: ContractState }) as ContractState;
  return { cs, l: ledger(ledgerState(read)) };
}

const sha16 = (b: Uint8Array) => `${createHash('sha256').update(b).digest('hex').slice(0, 16)}…`;

/** What a checker should know about who can change this contract, and whether its 'stamp' key is this build's. */
function describeContract(cs: ContractState): string {
  const a = cs.maintenanceAuthority;
  const vk = cs.operation('stamp')?.verifierKey;
  const want = (expectedVk as Record<string, string | undefined>)['stamp'];
  const key = !vk?.length
    ? 'no stamp circuit'
    : `stamp key ${sha16(vk)}${want ? (createHash('sha256').update(vk).digest('hex') === want ? ' (same as this build)' : ' (DIFFERENT from this build)') : ''}`;
  return `${key}; maintenance authority: ${a.committee.length} key(s), threshold ${a.threshold}, ${a.counter} update(s) so far`;
}

try {
  const as = need('as');
  const forHandle = need('for');
  if (!address) throw new Error('No room address: pass --address or record one in deployments/preview-room.json.');
  const { digest, label } = await digestArg();

  // Both paths start read-only, from the indexer: no wallet yet.
  loadEnv();
  const config = getConfig(network);
  const pdp = indexerPublicDataProvider(config.indexer, config.indexerWS);
  const tip = await pdp.queryBlock();
  if (!tip) throw new Error('The indexer returned no block.');
  const now = await readChain(pdp, tip.height);
  if (!now) throw new Error(`No contract at ${address} at block ${tip.height}.`);
  const { cs, l } = now;
  const sk = memberKey(as);
  const them = pick(l, forHandle);

  if (argv.includes('--verify')) {
    const readAt = async (height: number): Promise<Ledger | null> => (await readChain(pdp, height))?.l ?? null;
    const handles = opt('author') ? [opt('author')!] : [as, forHandle];
    for (const h of handles) {
      if (h !== as && h !== forHandle) throw new Error(`--author must be @${as} or @${forHandle}: only a member of the pair can stamp for it.`);
    }
    if (!isMutual(l, sk, them)) logger.warn(`@${as} and @${forHandle} are not matched, so neither can have stamped anything for the pair.`);
    logger.info(`Room ${address.slice(0, 16)}… at block ${tip.height}: ${describeContract(cs)}.`);
    logger.info(`Checking ${label} (sha256 ${toHex(digest).slice(0, 16)}…) for @${as} and @${forHandle}, as @${as}.`);
    let found = 0;
    for (const h of handles) {
      const author = h === as ? publicKey(sk) : them;
      const i = stampIndexOf(sk, them, author, digest);
      if (!(l.notes.member(i) && isStampValue(l.notes.lookup(i)))) {
        logger.info(`  ✘ @${h} has not stamped this file for the pair.`);
        continue;
      }
      found++;
      let when = '';
      if (!argv.includes('--no-date')) {
        // Binary search over past states: the indexer sees which block (so which stamp) we look for.
        const from = r.contract?.address === address ? r.contract.blockHeight : 1;
        const block = await firstBlockWith(readAt, i, from, tip.height);
        const t = block === undefined ? undefined : await blockTime(config.indexer, block);
        when = `${block !== undefined ? ` in block ${block}` : ''}${t ? ` (${t.toISOString()})` : ''}`;
      }
      logger.info(`  ✔ @${h} stamped this file for the pair${when}. Entry ${toHex(i).slice(0, 16)}…`);
    }
    if (found === 0 && stampLiveOn(cs) && cs.maintenanceAuthority.counter > 1n) {
      logger.warn(
        `The maintenance authority has changed this contract ${cs.maintenanceAuthority.counter} time(s) (adding 'stamp' was one). ` +
          'If you expected a stamp here, a later update could have removed it: check earlier states on the indexer.',
      );
    }
    process.exitCode = found > 0 ? 0 : 1;
  } else {
    if (!stampLiveOn(cs)) throw new Error('This room has no stamp circuit yet. Run npm run stamp:upgrade first.');
    const problem = stampProblem(l, sk, them, digest);
    if (problem === 'not-matched' || !isMutual(l, sk, them)) throw new Error(`@${as} and @${forHandle} are not matched.`);
    if (problem === 'already-stamped') {
      logger.info(`@${as} already stamped ${label} for @${forHandle}. Check it with --verify.`);
    } else {
      logger.info(`Room ${address.slice(0, 16)}… at block ${tip.height}: ${describeContract(cs)}. Opening the wallet to stamp.`);
      const s = await openSession();
      try {
        const rec = await call(s, address, as, 'stamp', prepareStamp(memberState(address, as), them), stampArgs(digest));
        // The public record names the act, never the file or its digest.
        r.acts.push({ ...rec, note: `act: @${as} stamps a file for @${forHandle}` });
        writeRoom(r);
        const after = await readLedger(s, address);
        const i = stampIndexOf(sk, them, publicKey(sk), digest);
        if (!after.notes.member(i)) throw new Error('The stamp transaction landed, but the entry is not on the ledger.');
        logger.info(
          `✔ @${as} stamped ${label} (sha256 ${toHex(digest).slice(0, 16)}…) for @${forHandle} in block ${rec.blockHeight}, tx ${rec.txHash} ` +
            `(proof ${rec.provingMs} ms, total ${rec.totalMs} ms). @${forHandle} can check it with their key and the same file.`,
        );
      } finally {
        await s.stop();
      }
    }
  }
} catch (err) {
  logger.error(`stamp failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
