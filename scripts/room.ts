// Deploys the open demo room to Preview, admits the cast, and seeds the story.
//   npm run room:preview            # deploy (unless already deployed), admit the missing cast, run the missing seeds
//   npm run room:preview -- --force # deploy a fresh room
// The admin secret is public (see src/room-public.ts), so the browser can self-admit through Lace.
// Member keys are created in .env.preview (gitignored) and never printed. deployments/preview-room.json gets public data only.
// SPDX-License-Identifier: Apache-2.0
import { call, deployMutual, logger, openSession, readLedger } from '../src/session.js';
import { hexPoint } from '../src/deployments.js';
import { alreadySignalled, handleBytes, isMutual, prepareNote, prepareSignal, publicKey } from '../src/cleave.js';
import { encodeProfile } from '../src/profile.js';
import { noteLeft, sealNote } from '../src/note.js';
import { ROOM_CAST, ROOM_LABEL, ROOM_NOTES, ROOM_SEEDS, roomAdminSecret } from '../src/room-public.js';
import { memberState, readRoom, rememberOutgoing, roomMemberKey, syncMember, writeRoom } from '../src/room.js';
import { noteCounts } from '../src/stamp.js';

const s = await openSession();
try {
  const r = readRoom(s.config.networkId);
  const adminSecret = await roomAdminSecret();

  let address = r.contract?.address;
  if (address && process.argv.includes('--force')) address = undefined;
  if (address) {
    try {
      await readLedger(s, address);
      logger.info(`Open room already deployed at ${address}.`);
    } catch {
      logger.warn(`Recorded room ${address} is not readable; deploying a new one.`);
      address = undefined;
    }
  }
  if (!address) {
    logger.info('Deploying the open room...');
    const t0 = performance.now();
    const tx = await deployMutual(s, adminSecret);
    address = tx.contractAddress;
    r.contract = {
      address,
      txId: tx.txId,
      txHash: tx.txHash,
      blockHeight: tx.blockHeight,
      blockHash: tx.blockHash,
      deployer: String(s.wallet.unshieldedKeystore.getBech32Address()),
      deployedAt: new Date().toISOString(),
      deployMs: Math.round(performance.now() - t0),
    };
    r.adminSecret = { ...r.adminSecret, derivation: `sha256(utf8("${ROOM_LABEL}"))` };
    r.members = [];
    r.seeds = [];
    r.acts = [];
    writeRoom(r);
    logger.info(`✔ Room deployed at ${address} (block ${tx.blockHeight})`);
  }

  for (const m of ROOM_CAST) {
    const pk = publicKey(roomMemberKey(m.handle));
    const l = await readLedger(s, address);
    if (l.directory.member(handleBytes(m.handle))) continue;
    const rec = await call(s, address, 'admin', 'admit', { adminSecret, outgoing: [] }, [handleBytes(m.handle), pk, encodeProfile(m.profile)]);
    r.members = [...r.members.filter((x) => x.handle !== m.handle), { handle: m.handle, profile: m.profile, publicKey: hexPoint(pk), admitTx: rec.txHash }];
    writeRoom(r);
  }

  for (const [from, to] of ROOM_SEEDS) {
    const l = await readLedger(s, address);
    const ps = memberState(address, from);
    const target = publicKey(roomMemberKey(to));
    if (alreadySignalled(l, ps.secretKey!, target)) continue;
    const prepared = prepareSignal(ps, l, target);
    const rec = await call(s, address, from, 'signal', prepared);
    rememberOutgoing(address, from, prepared.outgoing);
    r.seeds.push({ ...rec, note: `seed: ${from} seals for ${to}` });
    writeRoom(r);
  }

  // Every sealer's device comes online and syncs (answer, then confirm), so the
  // seeded mutual pairs become recorded matches. Two passes: one side answers,
  // the other confirms.
  const sealers = [...new Set(ROOM_SEEDS.map(([from]) => from))];
  for (let pass = 0; pass < 2; pass++) {
    for (const h of sealers) {
      const did = await syncMember(s, address, h, 'seed sync');
      if (did.length) {
        r.seeds.push(...did);
        writeRoom(r);
      }
    }
  }

  // The matched pairs leave each other their notes, encrypted for the pair.
  for (const { from, to, note } of ROOM_NOTES) {
    const l = await readLedger(s, address);
    const ps = memberState(address, from);
    const them = publicKey(roomMemberKey(to));
    if (!isMutual(l, ps.secretKey!, them)) {
      logger.warn(`Skipping the note ${from} → ${to}: they are not matched.`);
      continue;
    }
    if (noteLeft(l, ps.secretKey!, them)) continue;
    const rec = await call(s, address, from, 'leaveNote', prepareNote(ps, them), [await sealNote(ps.secretKey!, them, note)]);
    r.seeds.push({ ...rec, note: `seed: ${from} leaves a note for ${to}` });
    writeRoom(r);
  }

  const l = await readLedger(s, address);
  // Notes and stamps share the notes map: count them apart.
  const c = noteCounts(l);
  logger.info(`Room ${address} (v${l.version}): ${l.memberCount} members, ${l.signalCount} signals, ${l.matchCount} matches, ${c.notes} notes, ${c.stamps} stamps.`);
  logger.info(`Proof timings (ms): ${s.proofTimings.map((t) => t.ms).join(', ')}`);
} catch (err) {
  logger.error(`room failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
