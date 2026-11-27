// Real-proof end-to-end run of Cleave on Preview, using the same SDK the UI uses.
//   alice → acme      one-sided: acme sees "1 admirer", nobody can tell who; no match
//   acme → alice      acme's signal answers alice's entry in the same transaction
//   alice confirm     alice's client finds the answer and records the match
//   carol confirm     a forged confirm is rejected before any transaction is sent
// It resumes: steps already on chain are skipped. Results go to deployments/preview.json.
// SPDX-License-Identifier: Apache-2.0
import { network } from '../src/env.js';
import { call, loadOutgoing, logger, openSession, readLedger, saveOutgoing, type CallRecord } from '../src/session.js';
import { readDeployment, writeDeployment } from '../src/deployments.js';
import { memberKey } from '../src/demo.js';
import {
  admirerCount,
  alreadySignalled,
  isMatched,
  pendingActions,
  prepareConfirm,
  prepareSignal,
  publicKey,
  randomScalar,
  toHex,
  unanswered,
} from '../src/cleave.js';
import type { CleavePrivateState } from '../contract/witnesses.js';
import type { Ledger } from '../contract/index.js';

const s = await openSession();
const steps: (CallRecord & { note?: string })[] = [];
const checks: { name: string; ok: boolean; detail?: string }[] = [];
const check = (name: string, ok: boolean, detail?: string) => {
  checks.push({ name, ok, ...(detail ? { detail } : {}) });
  (ok ? logger.info.bind(logger) : logger.error.bind(logger))(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ` (${detail})` : ''}`);
};

/** Every value a ledger write could carry, as hex, to test that no identity leaked. */
function ledgerValues(l: Ledger): Set<string> {
  const out = new Set<string>();
  for (const [tag, e] of l.inbox) {
    out.add(toHex(tag));
    out.add(e.x.toString(16));
    out.add(e.y.toString(16));
  }
  for (const v of l.spent) out.add(toHex(v));
  for (const v of l.responses) out.add(toHex(v));
  for (const v of l.matches) out.add(toHex(v));
  return out;
}

try {
  const d = readDeployment(network, s.config.networkId);
  const address = d.contract?.address;
  if (!address) throw new Error('No deployment in deployments/preview.json; run npm run deploy:preview first.');
  const sk = { alice: memberKey('alice'), acme: memberKey('acme'), carol: memberKey('carol') };
  const pk = { alice: publicKey(sk.alice), acme: publicKey(sk.acme), carol: publicKey(sk.carol) };
  const outgoing = loadOutgoing(address);
  const stateOf = (h: keyof typeof sk): CleavePrivateState => ({ secretKey: sk[h], outgoing: outgoing[h] ?? [] });

  let l = await readLedger(s, address);
  const acmeBefore = admirerCount(l, sk.acme);
  const carolBefore = admirerCount(l, sk.carol);

  // 1. alice → acme
  if (!alreadySignalled(l, sk.alice, pk.acme)) {
    const before = ledgerValues(l);
    const ps = prepareSignal(stateOf('alice'), l, pk.acme);
    steps.push({ ...(await call(s, address, 'alice', 'signal', ps)), note: 'alice signals acme' });
    outgoing['alice'] = [...ps.outgoing];
    saveOutgoing(address, 'alice', ps.outgoing);
    l = await readLedger(s, address);
    check('one-sided: no match yet', !isMatched(l, sk.alice, pk.acme) && !isMatched(l, sk.acme, pk.alice));
    check('acme sees one more admirer', admirerCount(l, sk.acme) === acmeBefore + 1, `${acmeBefore} → ${admirerCount(l, sk.acme)}`);
    check('carol sees nothing new', admirerCount(l, sk.carol) === carolBefore);
    const fresh = [...ledgerValues(l)].filter((v) => !before.has(v));
    const identities = [pk.alice.x, pk.alice.y, pk.acme.x, pk.acme.y, sk.alice, sk.acme].map((v) => v.toString(16));
    check(
      'new ledger values carry no member key',
      fresh.length > 0 && fresh.every((v) => !identities.some((id) => v.includes(id))),
      `${fresh.length} new values`,
    );
  } else {
    logger.info('alice → acme already on chain; skipping.');
  }

  // 2. acme → alice (answers alice's entry in the same transaction)
  l = await readLedger(s, address);
  if (!alreadySignalled(l, sk.acme, pk.alice)) {
    const open = unanswered(l, sk.acme, pk.alice).length;
    check('acme has an unanswered entry to answer', open >= 1, `${open} unanswered`);
    const ps = prepareSignal(stateOf('acme'), l, pk.alice);
    steps.push({ ...(await call(s, address, 'acme', 'signal', ps)), note: 'acme signals alice (and answers her entry)' });
    outgoing['acme'] = [...ps.outgoing];
    saveOutgoing(address, 'acme', ps.outgoing);
  } else {
    logger.info('acme → alice already on chain; skipping.');
  }

  // 3. alice's client syncs and confirms
  l = await readLedger(s, address);
  const actions = pendingActions(l, stateOf('alice'));
  const conf = actions.find((a) => a.kind === 'confirm');
  if (!isMatched(l, sk.alice, pk.acme)) {
    check('alice has a confirm pending', conf !== undefined, JSON.stringify(actions.map((a) => a.kind)));
    if (conf) {
      steps.push({ ...(await call(s, address, 'alice', 'confirm', prepareConfirm(stateOf('alice'), conf.sig))), note: 'alice confirms' });
    }
    l = await readLedger(s, address);
  }
  check('match visible to alice', isMatched(l, sk.alice, pk.acme));
  check('match visible to acme', isMatched(l, sk.acme, pk.alice));
  check('carol cannot see it', !isMatched(l, sk.carol, pk.alice) && !isMatched(l, sk.carol, pk.acme));
  check('acme has nothing left to do', pendingActions(l, stateOf('acme')).length === 0);
  logger.info(`Ledger: ${l.memberCount} members, ${l.signalCount} signals, ${l.matchCount} matches`);

  // 4. carol forges a confirm on alice: rejected locally, so no transaction is sent
  const forged = { target: pk.alice, ephemeral: randomScalar(), slot: 0 };
  try {
    await call(s, address, 'carol', 'confirm', prepareConfirm(stateOf('carol'), forged));
    check('forged confirm rejected', false, 'it went through');
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    check('forged confirm rejected', /No such seal|haven't sealed for them/.test(msg), msg.slice(0, 160));
  }

  d.e2e = { runAt: new Date().toISOString(), steps: [...(d.e2e?.steps ?? []), ...steps], checks };
  writeDeployment(d);
  logger.info(`Proof timings (ms): ${s.proofTimings.map((t) => `${t.ms}${t.retries ? `(+${t.retries} retries)` : ''}`).join(', ')}`);
  if (checks.some((c) => !c.ok)) process.exitCode = 1;
} catch (err) {
  logger.error(`e2e failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
