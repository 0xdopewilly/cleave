// Deploys the open demo room to Preview, admits the cast, and seeds the story.
//   npm run room:preview            # deploy (unless already deployed), admit the missing cast, run the missing seeds
//   npm run room:preview -- --force # deploy a fresh room
// The admin secret is public (see src/room-public.ts), so the browser can self-admit through Lace.
// Member keys are created in .env.preview (gitignored) and never printed. deployments/preview-room.json gets public data only.
// SPDX-License-Identifier: Apache-2.0
import { call, deployMutual, logger, openSession, readLedger } from '../src/session.js';
import { hexPoint } from '../src/deployments.js';
import { alreadySignalled, handleBytes, prepareSignal, publicKey } from '../src/mutual.js';
import { ROOM_CAST, ROOM_SEEDS, roomAdminSecret } from '../src/room-public.js';
import { memberState, readRoom, rememberOutgoing, roomMemberKey, syncMember, writeRoom } from '../src/room.js';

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
    const rec = await call(s, address, 'admin', 'admit', { adminSecret, outgoing: [] }, [handleBytes(m.handle), pk]);
    r.members = [...r.members.filter((x) => x.handle !== m.handle), { ...m, publicKey: hexPoint(pk), admitTx: rec.txHash }];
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
    // Bob and Carol's devices sync after Carol answers, so their match lands.
    if (from === 'carol' && to === 'bob') {
      for (const h of ['bob', 'carol']) r.seeds.push(...(await syncMember(s, address, h, 'seed sync')));
      writeRoom(r);
    }
  }

  const l = await readLedger(s, address);
  logger.info(`Room ${address}: ${l.memberCount} members, ${l.signalCount} signals, ${l.matchCount} matches.`);
  logger.info(`Proof timings (ms): ${s.proofTimings.map((t) => t.ms).join(', ')}`);
} catch (err) {
  logger.error(`room failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
