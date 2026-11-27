// What `@vercel/blob` resolves to in the tests. file.test.ts replaces it with an in-memory store (vi.mock),
// and this alias makes that mock apply wherever the module would otherwise be found: in CI the package
// isn't installed at the root, while on a machine that also installed ui/ it would resolve to
// ui/node_modules, under a different id, and the real client would run without credentials.
// SPDX-License-Identifier: Apache-2.0
const unmocked = (): never => {
  throw new Error('@vercel/blob is stubbed in tests: mock it with vi.mock.');
};
export const put = unmocked;
export const get = unmocked;
