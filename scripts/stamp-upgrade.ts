// Adds the stamp circuit to the deployed room in place: same address, same
// state, same members and matches. Midnight contracts keep one verifier key per
// circuit, and the deployer's maintenance key can insert a key for a new one.
//   npm run stamp:upgrade -- --dry-run   # every check below, then what it would do; no transaction
//   npm run stamp:upgrade                # insert stamp's verifier key (one maintenance transaction)
//   npm run stamp:upgrade -- --replace   # if 'stamp' already holds a different key: remove it, then insert ours
//   npm run stamp:upgrade -- --remove    # roll back: remove 'stamp' (only 'stamp'; stamps already made stay in notes)
//   [--address <hex>]                    # another deployment (default: the room in deployments/preview-room.json)
//
// Run it alone: nothing else may use the deployer wallet or .mutual-state meanwhile (room:act, e2e,
// a second run). A maintenance update that lands but fails (a reused counter, a filled slot) still
// pays its fee. If a run fails after it submitted, do not resend: run --dry-run, which reports
// whether the key landed.
//
// Before anything is sent it checks that:
//   - the local build is one build: each key file's SHA-256 is what the compiled JS records (expectedVk),
//     and the prover key and ZKIR for 'stamp' are there;
//   - every circuit already on chain has exactly the local verifier key (verifierKeysEqual, then
//     verifyContractState), so the clients keep working unchanged; it refuses if any differs;
//   - 'stamp' has no key yet (or the same one), unless --replace;
//   - this machine holds the contract's maintenance key and it is on the contract's committee.
// The maintenance key stays encrypted in .mutual-state/level; this script never prints it, or any
// part of it. The same key can add, replace or remove any circuit of the room: that is the trust
// placed in the deployer (see THREAT-MODEL.md).
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  submitInsertVerifierKeyTx,
  submitRemoveVerifierKeyTx,
  verifierKeysEqual,
  verifyContractState,
} from '@midnight-ntwrk/midnight-js-contracts';
import { ContractState, signatureVerifyingKey } from '@midnight-ntwrk/midnight-js-protocol/v9/compact-runtime';
import { logger, openSession, type Session } from '../src/session.js';
import { readRoom, writeRoom } from '../src/room.js';
import { CompiledCleaveContract, zkConfigPath, type CleaveCircuitId } from '../contract/compiled.js';
import { expectedVk } from '../contract/managed/cleave/contract/index.js';

const argv = process.argv.slice(2);
const flag = (k: string) => argv.includes(`--${k}`);
const opt = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const dryRun = flag('dry-run');
const replace = flag('replace');
const remove = flag('remove');

/** The circuits the room was deployed with. Their on-chain keys must not change. */
const EXISTING = ['admit', 'setProfile', 'signal', 'respond', 'confirm', 'leaveNote'] as const satisfies readonly CleaveCircuitId[];
const NEW = 'stamp' satisfies CleaveCircuitId;

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const short = (b: Uint8Array | undefined) => (b === undefined || b.length === 0 ? '(none)' : `${sha(b).slice(0, 16)}… ${b.length} B`);

async function onChain(s: Session, address: string) {
  const read = await s.providers.publicDataProvider.queryContractState(address as never);
  if (read === null) throw new Error(`No contract at ${address} on ${s.config.networkId}.`);
  if (read.contractState.era !== 'v9') throw new Error(`Expected a ledger 9 contract state, got ${read.contractState.era}.`);
  return { read, state: read.contractState.deserialize({ v9: ContractState }) as ContractState };
}

const keyOf = (state: ContractState, c: string): Uint8Array | undefined => {
  const k = state.operation(c)?.verifierKey;
  return k === undefined || k === null || k.length === 0 ? undefined : k;
};

const s = await openSession({ fund: !dryRun });
try {
  const r = readRoom(s.config.networkId);
  const address = opt('address') ?? r.contract?.address;
  if (!address) throw new Error('No room address: pass --address or record one in deployments/preview-room.json.');
  if (remove && replace) throw new Error('Pass --remove or --replace, not both.');
  logger.info(`${dryRun ? 'Dry run: ' : ''}${remove ? 'removing' : 'adding'} '${NEW}' ${remove ? 'from' : 'to'} ${address} on ${s.config.networkId}. Local build: ${zkConfigPath}`);

  // 1. The local build is one build.
  const local = new Map<string, Uint8Array>();
  for (const c of [...EXISTING, NEW]) {
    const vk = (await s.providers.zkConfigProvider.getVerifierKey(c)) as Uint8Array;
    const want = (expectedVk as Record<string, string>)[c];
    if (!want) throw new Error(`The compiled contract records no verifier key for '${c}': contract/managed/cleave is not the stamp build.`);
    if (sha(vk) !== want) throw new Error(`keys/${c}.verifier is not the key the compiled JS expects (${sha(vk).slice(0, 16)}… vs ${want.slice(0, 16)}…): mixed builds.`);
    local.set(c, vk);
  }
  for (const f of [`keys/${NEW}.prover`, `keys/${NEW}.verifier`, `zkir/${NEW}.bzkir`, `zkir/${NEW}.zkir`]) {
    if (!existsSync(join(zkConfigPath, f))) throw new Error(`Missing ${f} in ${zkConfigPath}.`);
  }
  logger.info(`Local '${NEW}' key ${short(local.get(NEW))}; prover key ${readFileSync(join(zkConfigPath, `keys/${NEW}.prover`)).length} B.`);

  // 2. Every circuit already on chain keeps its key.
  const { read, state } = await onChain(s, address);
  const onChainOps = state.operations().map((o) => (typeof o === 'string' ? o : Buffer.from(o).toString('hex')));
  logger.info(`On chain: entry points ${onChainOps.join(', ')}.`);
  const differ: string[] = [];
  for (const c of EXISTING) {
    const chainKey = keyOf(state, c);
    const same = chainKey !== undefined && verifierKeysEqual(local.get(c)!, chainKey);
    logger.info(`  ${c.padEnd(10)} on chain ${short(chainKey)}  local ${short(local.get(c))}  ${same ? 'same' : 'DIFFERENT'}`);
    if (!same) differ.push(c);
  }
  if (differ.length) throw new Error(`Refusing: the on-chain key differs from the local one for ${differ.join(', ')}. This build would break those circuits.`);
  await verifyContractState(EXISTING.map((c) => [c, local.get(c)!] as never), read.contractState, address as never);
  const unknown = onChainOps.filter((o) => !(EXISTING as readonly string[]).includes(o) && o !== NEW);
  if (unknown.length) throw new Error(`Refusing: the contract has entry points this build doesn't know: ${unknown.join(', ')}.`);
  logger.info(`✔ All ${EXISTING.length} deployed circuits match the local keys byte for byte (verifyContractState agrees).`);

  // 3. The stamp slot.
  const current = keyOf(state, NEW);
  let plan: 'insert' | 'replace' | 'remove' | 'nothing';
  if (remove) plan = current === undefined ? 'nothing' : 'remove';
  else if (current === undefined) plan = 'insert';
  else if (verifierKeysEqual(current, local.get(NEW)!)) plan = 'nothing';
  else if (replace) plan = 'replace';
  else throw new Error(`Refusing: '${NEW}' already holds a different key on chain (${short(current)}). Pass --replace to remove it and insert the local one.`);

  // 4. The maintenance key: held here, and on the committee.
  const authority = state.maintenanceAuthority;
  const held = await s.providers.privateStateProvider.getSigningKey(address as never);
  if (held === null || held === undefined) {
    throw new Error(`This machine holds no maintenance key for ${address} (looked in .mutual-state/level/${s.config.networkId === 'preview' ? 'preview' : '<network>'}).`);
  }
  const onCommittee = authority.committee.some((vk) => String(vk) === String(signatureVerifyingKey(held)));
  if (!onCommittee) throw new Error('Refusing: the maintenance key held here is not on the contract\'s committee.');
  if (authority.threshold !== 1) throw new Error(`Refusing: the committee needs ${authority.threshold} signatures; this script signs with one key.`);
  logger.info(`✔ Maintenance key held here and on the committee (${authority.committee.length} member(s), threshold ${authority.threshold}, update counter ${authority.counter}).`);

  if (plan === 'nothing') {
    logger.info(remove ? `'${NEW}' has no key on chain. Nothing to remove.` : `'${NEW}' already holds the local key on chain. Nothing to do.`);
  } else if (dryRun) {
    logger.info(
      plan === 'insert'
        ? `Would send 1 maintenance transaction: insert the verifier key for '${NEW}' (${short(local.get(NEW))}). Nothing else on the contract changes.`
        : plan === 'remove'
          ? `Would send 1 maintenance transaction: remove '${NEW}''s key (${short(current)}). The other ${EXISTING.length} circuits and all data stay; stamps already made stay in notes.`
          : `Would send 2 maintenance transactions: remove '${NEW}''s key (${short(current)}), then insert the local one (${short(local.get(NEW))}).`,
    );
    logger.info('Dry run: no transaction sent.');
  } else {
    const t0 = performance.now();
    const record = (what: string, res: { public: { txId: string; txHash: string; blockHeight: number; blockTimestamp?: number } }) => {
      const p = res.public;
      logger.info(`✔ ${what}: block ${p.blockHeight}${p.blockTimestamp ? ` (${new Date(p.blockTimestamp).toISOString()})` : ''}, tx ${p.txHash}`);
      r.acts.push({
        circuit: NEW,
        as: 'maintenance authority',
        txId: p.txId,
        txHash: p.txHash,
        blockHeight: p.blockHeight,
        provingMs: 0,
        totalMs: Math.round(performance.now() - t0),
        note: `${plan === 'remove' ? 'rollback' : 'upgrade'}: ${what}`,
      });
      writeRoom(r);
    };
    if (plan === 'replace' || plan === 'remove') {
      record(`remove the '${NEW}' verifier key`, (await submitRemoveVerifierKeyTx(s.providers as never, CompiledCleaveContract as never, address as never, NEW as never)) as never);
    }
    if (plan !== 'remove') {
      record(
        `insert the '${NEW}' verifier key`,
        (await submitInsertVerifierKeyTx(s.providers as never, CompiledCleaveContract as never, address as never, NEW as never, local.get(NEW)! as never)) as never,
      );
    }
    // Read it back: 'stamp' is as planned and every other key is as before.
    try {
      const after = await onChain(s, address);
      if (plan === 'remove') {
        if (keyOf(after.state, NEW) !== undefined) throw new Error(`'${NEW}' still has a key`);
        await verifyContractState(EXISTING.map((c) => [c, local.get(c)!] as never), after.read.contractState, address as never);
      } else {
        await verifyContractState([...EXISTING, NEW].map((c) => [c, local.get(c)!] as never), after.read.contractState, address as never);
      }
      logger.info(
        `✔ On chain now: ${plan === 'remove' ? `no '${NEW}', and the ${EXISTING.length} other circuits` : `all ${EXISTING.length + 1} circuits`} match the local keys ` +
          `(maintenance counter ${after.state.maintenanceAuthority.counter}). The room keeps its address and its state.`,
      );
    } catch (e) {
      throw new Error(
        `the transaction landed (logged above), but reading the result back failed: ${e instanceof Error ? e.message : String(e)}. ` +
          'Do not resend. Run --dry-run once the indexer catches up; it reports what is on chain.',
      );
    }
  }
} catch (err) {
  logger.error(`stamp:upgrade failed: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
