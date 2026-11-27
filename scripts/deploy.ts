// Deploys Cleave to Preview and admits the demo directory.
//   npm run deploy:preview            # deploy (unless already deployed) + admit missing members
//   npm run deploy:preview -- --force # deploy a fresh contract
// The admin secret and member keys are created on first use in .env.preview
// (gitignored) and never printed. deployments/preview.json gets public data only.
// SPDX-License-Identifier: Apache-2.0
import { encodeProfile } from '../src/profile.js';
import { randomBytes } from 'node:crypto';
import { ensureSecret, network } from '../src/env.js';
import { call, deployMutual, logger, openSession, readLedger } from '../src/session.js';
import { hexPoint, readDeployment, writeDeployment } from '../src/deployments.js';
import { handleBytes, publicKey } from '../src/cleave.js';
import { DEMO_HANDLES, memberKey } from '../src/demo.js';

const hex = (b: Uint8Array) => Buffer.from(b).toString('hex');

const s = await openSession();
try {
  const d = readDeployment(network, s.config.networkId);
  const adminSecret = Uint8Array.from(
    Buffer.from(ensureSecret('MUTUAL_ADMIN_SECRET', () => hex(randomBytes(32)), 'Mutual admin secret'), 'hex'),
  );

  let address = d.contract?.address;
  if (address && process.argv.includes('--force')) address = undefined;
  if (address) {
    try {
      await readLedger(s, address);
      logger.info(`Mutual already deployed at ${address}; admitting any missing members.`);
    } catch {
      logger.warn(`Recorded contract ${address} is not readable on ${network}; deploying a new one.`);
      address = undefined;
    }
  }
  if (!address) {
    logger.info(`Deploying Mutual to '${network}'...`);
    const t0 = performance.now();
    const tx = await deployMutual(s, adminSecret);
    const deployMs = Math.round(performance.now() - t0);
    address = tx.contractAddress;
    d.contract = {
      address,
      txId: tx.txId,
      txHash: tx.txHash,
      blockHeight: tx.blockHeight,
      blockHash: tx.blockHash,
      deployer: String(s.wallet.unshieldedKeystore.getBech32Address()),
      deployedAt: new Date().toISOString(),
      deployMs,
    };
    d.members = [];
    delete d.e2e;
    writeDeployment(d);
    logger.info(`✔ Deployed at ${address} (block ${tx.blockHeight}, ${deployMs} ms)`);
  }

  for (const handle of DEMO_HANDLES) {
    const pk = publicKey(memberKey(handle));
    const l = await readLedger(s, address);
    if (l.directory.member(handleBytes(handle))) {
      logger.info(`${handle} already admitted.`);
      continue;
    }
    const profile = encodeProfile({ headline: `Demo member ${handle}`, about: '', link: '', openTo: ['talk'] });
    const rec = await call(s, address, 'admin', 'admit', { adminSecret, outgoing: [] }, [handleBytes(handle), pk, profile]);
    d.members = [...d.members.filter((m) => m.handle !== handle), { handle, publicKey: hexPoint(pk), admitTx: rec.txHash }];
    writeDeployment(d);
  }
  const l = await readLedger(s, address);
  logger.info(`Directory: ${l.memberCount} members. Proof timings (ms): ${s.proofTimings.map((t) => t.ms).join(', ')}`);
} catch (err) {
  logger.error(`deploy failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
