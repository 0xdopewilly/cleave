// The open demo room on Preview: public facts that the browser and the Node scripts share.
//
// The room's admin secret is public on purpose: it is SHA-256 of a fixed label,
// so anyone can admit themselves to this one demo room from their browser
// through Lace. Real rooms keep the operator's secret private; the contract
// is the same.
// SPDX-License-Identifier: Apache-2.0
//
// Browser-safe: Web Crypto only.
import type { Profile } from './profile.js';
import type { Note } from './note.js';

export const ROOM_LABEL = 'cleave:open-room:v2';

/** The open demo room's name, shown everywhere the room is named. */
export const ROOM_NAME = 'Midnight Builders';
export const ROOM_NUMBER = '01';

/** SHA-256(utf8(ROOM_LABEL)): the open room's admin secret, public by design. */
export async function roomAdminSecret(): Promise<Uint8Array> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ROOM_LABEL));
  return new Uint8Array(d);
}

export interface CastMember {
  handle: string;
  /** A public profile. The cast is a demo cast of fictional builders, labelled as such in the UI. */
  profile: Profile;
}

/**
 * The seeded cast. It is the same as the in-browser Sandbox, so the live room tells the same story.
 * Every person and company here is fictional, and every link is under .example.
 * Limits (bytes, UTF-8): headline 60, about 140, link 48; see LIMITS in profile.ts.
 */
export const ROOM_CAST: readonly CastMember[] = [
  // The four from v1: a ZK engineer, a hiring team, an engineering manager, a designer
  { handle: 'alice', profile: { headline: 'Staff engineer, ZK circuits', about: 'Ten years of backend, two writing Compact. Toronto. Want a partner for a payroll app that proves salary bands, not salaries.', link: 'alice.example', openTo: ['build', 'cofound'] } },
  { handle: 'acme', profile: { headline: 'Acme Robotics · platform team, hiring', about: 'Fleet telemetry for warehouse robots. Hiring one Compact engineer to own our proofs. Remote, within 3 hours of CET.', link: 'acme.example/jobs', openTo: ['hire', 'build'] } },
  { handle: 'bob', profile: { headline: 'Engineering manager, wallets', about: 'Shipped wallets at two startups in Dublin. Now curious how selective disclosure feels to someone who is not a developer.', link: 'bob.example', openTo: ['talk', 'advise'] } },
  { handle: 'carol', profile: { headline: 'Product designer, privacy UX', about: 'I design consent screens people actually read. Based in Lisbon. Open to a founding design role on a team with real users.', link: 'carol.example', openTo: ['cofound', 'work'] } },
  // Engineers
  { handle: 'ifeoma', profile: { headline: 'Compact engineer, contract work', about: 'Wrote an escrow contract in Compact that a few teams have forked. Lagos, UTC+1. Taking paid work on circuits that will be audited.', link: 'ifeoma.example', openTo: ['work', 'build'] } },
  { handle: 'jun.park', profile: { headline: 'Principal engineer, proof systems', about: 'Built prover pipelines for a rollup in Seoul. Now working on faster Compact proofs in the browser. Happy to review designs.', link: 'junpark.example', openTo: ['build', 'advise'] } },
  { handle: 'noor', profile: { headline: 'Smart contract engineer, Solidity to Compact', about: 'Four years of Solidity in Cairo. Ported two of my contracts to Compact last month. Looking for a full-time Compact role.', link: 'noor.example', openTo: ['work'] } },
  { handle: 'viktor', profile: { headline: 'Infrastructure engineer, nodes and provers', about: 'Tallinn. I run two Preview nodes and a proof server for friends. Looking for a team to join full time.', link: 'viktor.example', openTo: ['work', 'build'] } },
  { handle: 'beatriz', profile: { headline: 'Data engineer, indexers', about: 'I build indexers in São Paulo. Want to make Midnight data easy to query without exposing anything that should stay shielded.', link: 'beatriz.example', openTo: ['build', 'work'] } },
  { handle: 'paolo', profile: { headline: 'Mobile developer, React Native and Swift', about: 'Shipped two wallet apps from Manila. Trying to get proof generation working on a mid-range Android phone.', link: 'paolo.example', openTo: ['work', 'build'] } },
  { handle: 'hiro', profile: { headline: 'Game developer, hidden information games', about: 'Osaka. Building a card game where your hand stays private and the rules are still enforced. Want a Compact pair partner.', link: 'hiro.example', openTo: ['build', 'talk'] } },
  // Research, security and compliance
  { handle: 'renata', profile: { headline: 'Cryptography researcher', about: 'PhD on elliptic curve protocols, now in Porto. I will read your protocol notes for free if the problem is interesting.', link: 'renata.example/papers', openTo: ['advise', 'talk'] } },
  { handle: 'tomasz.k', profile: { headline: 'Security auditor, Compact and Solidity', about: 'Six years auditing DeFi from Warsaw. In Compact I look for missing asserts, witness misuse and what disclose() leaks.', link: 'tk-audits.example', openTo: ['work', 'advise'] } },
  { handle: 'zainab', profile: { headline: 'Lawyer turned engineer, compliance', about: 'Ten years in financial regulation in London. I can tell you what a regulator will ask about your disclosure rules.', link: 'zainab.example', openTo: ['advise', 'talk'] } },
  // Product, design, docs and community
  { handle: 'lucia', profile: { headline: 'Junior product designer', about: 'Two years at an agency in Mexico City. Want a mentor and a product with real users to learn privacy UX on.', link: 'lucia.example', openTo: ['work', 'talk'] } },
  { handle: 'anjali', profile: { headline: 'Product manager, identity', about: 'Four years on KYC flows at a bank in Singapore. Want to build age and residency checks that reveal nothing else.', link: 'anjali.example', openTo: ['build', 'work'] } },
  { handle: 'fiona', profile: { headline: 'Technical writer, docs and tutorials', about: 'I turn working code into docs people finish. Writing a Compact tutorial series in Edinburgh and need blunt reviewers.', link: 'fiona.example/writing', openTo: ['work', 'talk'] } },
  { handle: 'kwame', profile: { headline: 'DevRel at a Compact tooling startup', about: 'I run Thursday office hours for Compact builders in Accra. Looking for rough demos to walk through on stream.', link: 'kwame.example', openTo: ['talk', 'build'] } },
  { handle: 'arjun', profile: { headline: 'CS student, first Compact contract', about: 'Final year in Bengaluru. Built a private vote for my hostel council. Looking for an internship or someone to review my code.', link: 'arjun.example', openTo: ['work', 'talk'] } },
  // Teams, founders and money
  { handle: 'quietledger', profile: { headline: 'Quietledger · team of 4, hiring', about: 'Private invoicing for small exporters. Seed funded. Hiring a founding mobile engineer. Nairobi, or remote within 3 hours.', link: 'quietledger.example/jobs', openTo: ['hire'] } },
  { handle: 'dara', profile: { headline: 'Founder, private health records', about: 'Ex-nurse in Melbourne. Building a way to share one test result without the whole file. Need a technical co-founder.', link: 'dara.example', openTo: ['cofound', 'raise'] } },
  { handle: 'mateo', profile: { headline: 'Second-time founder, B2B payments', about: 'Sold my first company, a payroll tool in Buenos Aires. Now building private supplier payments. Raising a small pre-seed.', link: 'mateo.example', openTo: ['raise', 'cofound'] } },
  { handle: 'helena', profile: { headline: 'Angel investor, privacy infrastructure', about: 'Ran payments ops for 12 years in Zurich. I write first checks of 25k to 100k. Show me a working demo before a deck.', link: 'helena.example', openTo: ['invest', 'advise'] } },
  { handle: 'sami', profile: { headline: 'Grants lead, small ecosystem fund', about: 'We fund open-source Compact libraries, 5k to 40k. Berlin. Tell me what you would build if rent were covered for 6 months.', link: 'sami.example/grants', openTo: ['invest', 'talk'] } },
];

/**
 * The seed story: two matches (bob and carol, quietledger and paolo) and eight
 * one-sided seals that nobody can see, not even the person sealed for. They only
 * see a count. Each member seals at most once here, well under SLOTS.
 */
export const ROOM_SEEDS: readonly [from: string, to: string][] = [
  ['acme', 'alice'], // a hiring team wants alice
  ['dara', 'alice'], // a founder wants alice as technical co-founder
  ['bob', 'carol'], // match 1
  ['carol', 'bob'], // match 1 lands
  ['noor', 'acme'], // wants the job acme posted; acme sealed for someone else
  ['arjun', 'ifeoma'], // a student hoping for a code reviewer
  ['lucia', 'carol'], // a junior designer hoping for a mentor
  ['mateo', 'helena'], // a founder hoping for a first check
  ['tomasz.k', 'renata'], // an auditor who wants a cryptographer's read
  ['sami', 'hiro'], // the grants lead likes the card game
  ['quietledger', 'paolo'], // match 2
  ['paolo', 'quietledger'], // match 2 lands
];

/** Notes the seeded matches leave each other after matching (encrypted for the pair on chain). */
export const ROOM_NOTES: readonly { from: string; to: string; note: Note }[] = [
  { from: 'bob', to: 'carol', note: { text: 'Your consent screen mockups are the clearest I have seen. My team needs a reveal flow for our wallet. Call this week? I am free after 3pm Dublin time.', contact: 'bob@bob.example' } },
  { from: 'carol', to: 'bob', note: { text: 'Glad it was you. I want an engineer to pull the reveal flow apart before I test it with users. Thursday at 4pm works for me.', contact: 'carol@carol.example' } },
  { from: 'quietledger', to: 'paolo', note: { text: 'Your Android proof work is the exact problem we have. Founding mobile role, 4 days a week, remote. Can we talk on Tuesday?', contact: 'hiring@quietledger.example' } },
  { from: 'paolo', to: 'quietledger', note: { text: 'Happy to talk. I have a test build that proves on a mid-range Android. Slow, but it works. Send the job spec and a time.', contact: 'paolo@paolo.example' } },
];

/** A cast member as the UI's legacy Person fields. */
export const castPerson = (m: CastMember): { handle: string; role: string; org: string; profile: Profile } => ({
  handle: m.handle,
  role: m.profile.headline,
  org: '',
  profile: m.profile,
});
