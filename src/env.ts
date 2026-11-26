// Secrets for Mutual's Node scripts. They live in the repo-root .env.<network>,
// which is gitignored. Values are read and written here and never logged.
// SPDX-License-Identifier: Apache-2.0
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const network = process.env['MIDNIGHT_NETWORK'] ?? 'preview';
export const envFile = fileURLToPath(new URL(`../.env.${network}`, import.meta.url));

/** Load .env.<network> into process.env. Variables already set win. */
export function loadEnv(): void {
  if (!existsSync(envFile)) return;
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!;
  }
}

export function secret(name: string): string | undefined {
  return process.env[name]?.trim() || undefined;
}

export function requireSecret(name: string): string {
  const v = secret(name);
  if (!v) throw new Error(`${name} is not set in ${envFile}.`);
  return v;
}

/**
 * Return secret `name`, creating it with `make()` and appending it to
 * .env.<network> the first time. Existing values are never overwritten.
 */
export function ensureSecret(name: string, make: () => string, comment?: string): string {
  const existing = secret(name);
  if (existing) return existing;
  const value = make();
  appendFileSync(envFile, `${comment ? `# ${comment}\n` : ''}${name}=${value}\n`, { mode: 0o600 });
  process.env[name] = value;
  return value;
}
