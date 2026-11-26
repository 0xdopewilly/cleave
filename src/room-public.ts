// The open demo room on Preview: public facts that the browser and the Node scripts share.
//
// The room's admin secret is public on purpose: it is SHA-256 of a fixed label,
// so anyone can admit themselves to this one demo room from their browser
// through Lace. Real rooms keep the operator's secret private; the contract
// is the same.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto only.

export const ROOM_LABEL = 'mutual:open-room:v1';

/** SHA-256(utf8(ROOM_LABEL)): the open room's admin secret, public by design. */
export async function roomAdminSecret(): Promise<Uint8Array> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ROOM_LABEL));
  return new Uint8Array(d);
}

export interface CastMember {
  handle: string;
  role: string;
  org: string;
}

/** The seeded cast. It is the same as the in-browser Sandbox, so the live room tells the same story. */
export const ROOM_CAST: readonly CastMember[] = [
  { handle: 'alice', role: 'Staff engineer', org: 'Initech' },
  { handle: 'acme', role: 'Hiring · platform team', org: 'Acme Robotics' },
  { handle: 'globex', role: 'Hiring · infrastructure', org: 'Globex' },
  { handle: 'umbra', role: 'Founding engineer search', org: 'Umbra Labs' },
  { handle: 'hooli', role: 'Hiring · payments', org: 'Hooli' },
  { handle: 'bob', role: 'Engineering manager', org: 'Pied Piper' },
  { handle: 'carol', role: 'Product designer', org: 'Initech' },
];

/** The seed story: two companies sealed for Alice, Bob and Carol matched, Hooli's signal to Carol is one-sided. */
export const ROOM_SEEDS: readonly [from: string, to: string][] = [
  ['globex', 'alice'],
  ['acme', 'alice'],
  ['bob', 'carol'],
  ['carol', 'bob'],
  ['hooli', 'carol'],
];
