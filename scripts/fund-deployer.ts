// Waits for the deployer's faucet tNIGHT, registers it for DUST generation, and
// waits until the wallet holds enough DUST to deploy (60 DUST by default;
// MIDNIGHT_MIN_DUST changes it). Run: npm run fund:preview
// SPDX-License-Identifier: Apache-2.0
import { logger, openSession } from '../src/session.js';

const s = await openSession({ fund: true });
try {
  const state = await import('rxjs').then((Rx) => Rx.firstValueFrom(s.wallet.wallet.state()));
  const night = Object.values(state.unshielded.balances).reduce((a, v) => a + v, 0n);
  logger.info(`Deployer ${String(s.wallet.unshieldedKeystore.getBech32Address())}`);
  logger.info(`  NIGHT (base units): ${night}`);
  logger.info(`  DUST now: ${Number(state.dust.balance(new Date()) / 10n ** 12n) / 1000}`);
  logger.info('Funded and ready to deploy.');
} finally {
  await s.stop();
}
