# Evidence

Everything here is either a public transaction you can look up, or a command you can run. Nothing on this page needs our keys, our servers or our word.

- **Contract v2** ([`contract/cleave.compact`](contract/cleave.compact)) is the submission. It is deployed on Preview as room `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`: its seed run, a human match with sealed files both ways, and the in-place upgrade that added `stamp` are in [v2 on Preview](#v2-on-preview).
- **Contract v1** is the earlier version, already on Preview. Its transactions below show that the whole loop works with real proofs: a person in a browser, Lace, the proof server, the chain and the indexer. v1 has a forged-match bug that v2 fixes ([THREAT-MODEL.md](THREAT-MODEL.md#what-we-found-in-our-own-v1-and-fixed-in-v2)). Read the v1 tables as "this works end to end", not as evidence for v2's fixes.

---

## Verify in 5 minutes

### 1. Run the tests (a few minutes, no wallet and no chain)

The tests run the compiled contract in memory with `compact-runtime`. They need no proof server, node or indexer.

```bash
# The Compact toolchain, pinned to the version CI uses
curl --proto '=https' --tlsv1.2 -LsSf \
  https://github.com/midnightntwrk/compact/releases/download/compact-v0.5.3/compact-installer.sh | sh
export PATH="$HOME/.local/bin:$PATH"
compact update 0.36.1

git clone https://github.com/0xdopewilly/cleave && cd cleave
npm ci                  # Node 22.12 or later
npm run compile:fast    # compiles contract/cleave.compact, without proving keys
npm test                # expected: 261 passing, in 13 files
```

To watch the contract refuse attacks, run only the attack files. Each test calls the compiled contract and checks the exact assert message:

```bash
npx vitest run src/test/v2-fixes.sim.test.ts src/test/attacks.sim.test.ts
```

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs the same steps on every push: compile, root type check, tests, and a UI type check. A green run on the public repository: [actions/runs/46115895383](https://github.com/0xdopewilly/cleave/actions/runs/46115895383), on 2026-11-27 (compile with Compact 0.36.1, root type check, 261 tests in 13 files, UI type check).

### 2. Look up our transactions on the Preview indexer (1 minute)

This is a public GraphQL endpoint, so no key is needed. Paste this to see each transaction's block, circuit, fee and result:

```bash
for h in \
  28708c7b3a2b93c4747051d0d70ab742e834fad6e8689a9e1058088f05ada670 \
  2ea51bd2a7349e5087eed327d61028079a630a451f6799dd22843bf246b8742a \
  cb8201175b195be56859b89a7ad657b9c2a30219bc0eccc77ac25389abdd98be \
  2b46214d869d88a1ebfe11c11a57eaf06b0a3e66ca8b2ffcd79f56958172fc16 \
  6ac88f02edeeaa5298c31c9962cd0897505352ae595bc4a2d4d783c4857c9098 \
  f31cdb2bf823225f5d44ff08715539546006d17b4ff9c005d992f3e6bb4c6184 \
  9b6c91c567207a1caf7c29364372c71f601395c223710ab9ca09c02948994e4f \
  8b00268b30060a987a0ec2d4135be60e0c28a4e84c6503a35d0074a9e6af84f0 \
  000a5ff01aa9cc4d446d41924454f0e08ecacbd7d6105c9e1a7a906d0dbd00ba
do
  curl -s https://indexer.preview.midnight.network/api/v4/graphql \
    -H 'content-type: application/json' \
    --data '{"query":"{ transactions(offset: {hash: \"'"$h"'\"}) { hash block { height } ... on RegularTransaction { fees { paidFees } transactionResult { status } } contractActions { __typename address ... on ContractCall { entryPoint } } } }"}'
  echo
done
```

These are the v2 room's human match, from a browser `admit` to both notes with their sealed files ([table](#a-human-match-on-v2-with-sealed-files-both-ways)), then the maintenance update that added `stamp` and the first stamp ([table](#stamps-a-seventh-circuit-on-the-live-v2-room)). Each line should show `"status":"SUCCESS"` and the block. Calls show their circuit (`entryPoint`); the upgrade shows as a `ContractUpdate` on the same address. The v1 hashes are in [the v1 human-in-the-loop match](#a-human-in-the-loop-match-in-the-open-room).

To see the most recent call on a contract:

```bash
curl -s https://indexer.preview.midnight.network/api/v4/graphql \
  -H 'content-type: application/json' \
  --data '{"query":"{ contractAction(address: \"55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90\") { __typename transaction { hash block { height } } ... on ContractCall { entryPoint } } }"}'
```

At block 287,074 this still returned the `confirm` at 282,844.

### 3. Read and decode a room's state (1 minute)

The indexer returns contract state as opaque bytes. Decoding them takes the compiled contract's own `ledger()`, which is what the app does in [`ui/src/app/ledger.ts`](ui/src/app/ledger.ts). From the repo root, after step 1:

```bash
cat > read-state.mjs <<'EOF'
import { ContractState } from '@midnightntwrk/onchain-runtime-v4';
import { ledger } from './contract/managed/cleave/contract/index.js';

const res = await fetch('https://indexer.preview.midnight.network/api/v4/graphql', {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({
    query: 'query($a: HexEncoded!){ contract(address: $a){ state } block { height } }',
    variables: { a: process.argv[2] },
  }),
});
const { data } = await res.json();
const l = ledger(ContractState.deserialize(Buffer.from(data.contract.state, 'hex')).data);
const size = (x) => (x ? [...x].length : undefined);
console.log({
  block: data.block.height,
  version: l.version,
  members: l.memberCount,
  signals: l.signalCount,
  matches: l.matchCount,
  envelopes: size(l.inbox),
  nullifiers: size(l.spent),
  answers: size(l.responses),
  profiles: size(l.profiles),
  notes: size(l.notes),
});
EOF
node read-state.mjs <v2 room address>
```

This decodes **v2** rooms. The v1 rooms use a different ledger layout. To decode them, compile `contract/mutual.compact` from the git history (`git log -- contract/mutual.compact`) into `contract/managed/cleave` instead.

We ran this script with the v1 contract against the v1 open room. At block 287,078 it showed 9 members, 8 signals, 2 matches, 8 envelopes, 16 nullifiers and 40 answers. The first v1 contract showed 5 members, 2 signals and 1 match.

---

## v1 on Preview (superseded)

Fees are in specks, the smallest unit of DUST, as the indexer reports them. The DUST figures assume 10^15 specks per DUST. Proving times come from our deployment records and were measured on the proof server, `midnightntwrk/proof-server:9.0.2`.

### A human-in-the-loop match in the open room

Open room `55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90`, deployed at block 277,601 (tx `a6550ad86d6eac05eea6901550a129b44ad552dd0e0709a0358c05dfff85f932`).

A person joined from a browser through Lace and sealed for a cast member. The cast member sealed back from our script. The browser recorded the match.

| Block | Circuit | Tx hash | Who | Fee (specks) | ≈ DUST | Proving |
|---|---|---|---|---|---|---|
| 282,684 | `admit` | `546e14a2d4898229b1c59d571b0f17e44230f25e2e4fa1edf51e884ae50f4a81` | A person joins through Lace. The handle is public in the transaction. | 476,815,771,428,572 | 0.477 | not recorded |
| 282,701 | `signal` | `2af1a20faacc45a56b29d59becf094f603bf271b4ff2a62317a6e5307ddd0da7` | A seal from the browser. The chain does not say whose. | 274,300,674,687,987 | 0.274 | not recorded |
| 282,739 | `signal` | `c763b30ab4dceca238eb5b7f007499b370ce024ab181d7b491adee41ffbb6c0c` | @acme seals back (from our script, recorded in [`deployments/preview-room-v1.json`](deployments/preview-room-v1.json)) | 274,287,542,857,143 | 0.274 | 8.3 s |
| 282,743 | `respond` | `039fbe5c7fbea9c3309390bca3b724dfd0a7f0528bc2a4f62c9a1e935b64382c` | @acme's client answers 1 waiting envelope | 246,597,772,155,697 | 0.247 | 4.4 s |
| 282,747 | `respond` | `27a7a56dab4f342a475ac9c6bcfdbe8d614678bd3f7f53131826326fcf065368` | @acme's client answers 1 waiting envelope | 246,603,487,149,084 | 0.247 | 3.1 s |
| 282,844 | `confirm` | `408b2e4074a815cf61abdd3239413dba613e682e364bdb15d04178e2f7fe8c07` | The browser records the match | 396,737,142,857,143 | **0.397** | not recorded |

We checked every row on 26 Nov 2026 with the query in [step 2](#2-look-up-our-transactions-on-the-preview-indexer-1-minute). All six show `SUCCESS` and the circuit shown above.

Two honest notes on this match:
- **Three of these hashes are not in our own records**: the browser's `admit`, seal and `confirm`. A review pass found them by scanning Preview blocks 281,500 to 282,850. Nothing on chain names the sender of the browser's seal.
- **Timing gives this match away anyway.** The room had been quiet for about 5,000 blocks, then a new member joined and a match followed within 160 blocks. That is the small-room timing limit, [L4 in the threat model](THREAT-MODEL.md#l4-small-rooms-and-timing).

### The first contract: a scripted real-proof match

Contract `84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a`, deployed at block 277,474 (tx `346e7d76ef0a19e51fd02d6118fd4fa2666fa67d96c9366308c00b4f9256b8dd`). Five members were admitted. Full record: [`deployments/preview.json`](deployments/preview.json).

| Block | Circuit | Tx hash | Step | Fee (specks) | ≈ DUST | Proving |
|---|---|---|---|---|---|---|
| 277,509 | `signal` | `3abc4ab81f6ca8a23b43ac392bae2b293ba3dbede96a0db6d95219d7ee9b8c9c` | alice seals for acme | 229,083,428,571,429 | 0.229 | 6.5 s |
| 277,513 | `signal` | `9355d771c619bfaa4c222539e283130a202180d583636c43dcf53d597287b779` | acme seals for alice, and answers her envelope in the same transaction | 229,142,476,301,198 | 0.229 | 5.6 s |
| 277,517 | `confirm` | `8da10d944ca5931cadcdc8f7e3fc9d0e5e96c32e59fe529fdf5dbac8af5395ce` | alice's client sees the answer and confirms | 226,715,433,661,729 | 0.227 | 3.2 s |

The script (`npm run e2e:preview`) checked 11 things, and all passed:
- One-sided interest means no match.
- acme's admirer count went from 0 to 1.
- carol saw nothing new.
- None of the 9 new ledger values contains a member key.
- The match is visible to alice and acme, and not to carol.
- carol's forged `confirm` was refused with `failed assert: No such signal`, v1's wording.

---

## v2 on Preview

The v2 open room ("Room 01 · Midnight Builders") was deployed on 2026-11-27 and seeded with the demo cast by `npm run room:preview`. The full record, every transaction included, is [`deployments/preview-room.json`](deployments/preview-room.json). The v1 room's record is kept in [`deployments/preview-room-v1.json`](deployments/preview-room-v1.json).

- Contract address: `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a` (ledger field `version` = 2)
- Seeded state: 24 members, 12 seals, 2 matches (bob and carol; quietledger and paolo), 4 notes, in 43 transactions.

Fees are as the indexer reports them (`paidFees`, in specks; 1 DUST = 10^15 specks). Proving times come from the deploy script's proof-provider timer.

| What | Tx hash | Block | Fee (specks) | ≈ DUST | Proving |
|---|---|---|---|---|---|
| Deploy | `9462185d4e320649b855134b3af4aa64a49bda4fbc8bc41f7a41fa4a6a13fd29` | 287,005 | 7,320,328,178,587,465 | 7.32 | — |
| `admit`: alice joins with a profile | `68142dd59c00ecf06b34a9e150ac73b7fb7b0c791f687e4dd73a922939b9fec4` | 287,010 | 211,943,542,857,143 | 0.21 | — |
| `signal`: bob seals for carol | `d764066de03bd87cce3a0ca3cd7e981f65e5398f13e3a31d721b60b3bca38aa9` | 287,120 | 530,781,333,982,277 | 0.53 | 5.4 s |
| `signal`: carol seals for bob, and answers his envelope in the same transaction | `c0870863627e26be8768215f37b25dbe69980d4d05aae65afa4929a8137371e8` | 287,124 | 239,997,485,714,286 | 0.24 | 5.3 s |
| `respond`: acme answers one envelope | `23a2dd5f839355a1c8c81c26315c8df54fe945acee550ecdbd1811a209b089ad` | 287,160 | 232,347,510,659,132 | 0.23 | 1.6 s |
| `confirm`: bob records the match | `ce323b3d082ad713301bebc91e3e062e23ce79ab0041c337ae83595272d46551` | 287,164 | 311,722,742,857,143 | 0.31 | 1.4 s |
| `leaveNote`: bob's note for carol, encrypted for the pair | `51f4d65c32a2317d0910c5a57af84fd632dc168ce197ec5fe7f0b080f31feade` | 287,171 | 645,742,400,000,001 | 0.65 | 0.8 s |

Paste any of these hashes into the step 2 loop to check them. Refused calls never reach the chain: a failed `assert` stops the transaction while the proof is being built, so the refusals are evidenced by the tests (see the table below), not by transactions.

The seed record names who sealed for whom ("seed: acme seals for alice"). That is on purpose: the cast is fictional, one operator holds all cast keys, and the story is published so judges can check it. A real member's seals are never written anywhere but their own device.

### A human match on v2, with sealed files both ways

On 27 Nov 2026 a person joined the v2 room from a browser through Lace. They sealed for @acme and attached a résumé, which waited on their device. @acme sealed back from our script (`npm run room:act`). The browser recorded the match and sent its note with the résumé, and @acme replied with a note and a role brief. We checked every row on the indexer with the query in [step 2](#2-look-up-our-transactions-on-the-preview-indexer-1-minute): all seven show `SUCCESS` and the circuit below.

| Block | Time (UTC) | Circuit | Tx hash | Who | Fee (specks) | ≈ DUST | Proving |
|---|---|---|---|---|---|---|---|
| 290,758 | 06:32 | `admit` | `28708c7b3a2b93c4747051d0d70ab742e834fad6e8689a9e1058088f05ada670` | A person joins through Lace. The handle is public in the transaction. | 488,735,085,714,286 | 0.49 | not recorded |
| 291,528 | 07:49 | `signal` | `2ea51bd2a7349e5087eed327d61028079a630a451f6799dd22843bf246b8742a` | A seal from the browser. The chain doesn't say whose it is or who it's for. | 291,775,533,534,741 | 0.29 | not recorded |
| 292,010 | 08:37 | `signal` | `cb8201175b195be56859b89a7ad657b9c2a30219bc0eccc77ac25389abdd98be` | @acme seals back | 291,906,285,714,286 | 0.29 | 5.7 s |
| 292,014 | 08:38 | `respond` | `2b46214d869d88a1ebfe11c11a57eaf06b0a3e66ca8b2ffcd79f56958172fc16` | @acme's client answers the waiting envelope | 255,642,434,412,010 | 0.26 | 1.4 s |
| 292,040 | 08:40 | `confirm` | `6ac88f02edeeaa5298c31c9962cd0897505352ae595bc4a2d4d783c4857c9098` | The browser records the match. The room now has 3. | 333,913,758,355,500 | 0.33 | not recorded |
| 292,051 | 08:42 | `leaveNote` | `f31cdb2bf823225f5d44ff08715539546006d17b4ff9c005d992f3e6bb4c6184` | The browser's note for @acme, carrying the ref of its sealed résumé | 259,069,485,714,286 | 0.26 | not recorded |
| 292,098 | 08:46 | `leaveNote` | `9b6c91c567207a1caf7c29364372c71f601395c223710ab9ca09c02948994e4f` | @acme's note back, carrying the ref of its sealed role brief | 259,069,485,714,286 | 0.26 | 0.8 s |

What we checked:
- **The résumé opened on the other side.** @acme's client (`npm run room:act -- --as acme --read <handle>`) read the note from the chain and decrypted it. It then fetched the file from the live host, checked the blob against the ref inside the note, decrypted it with the pair's key and ran the type and macro checks again. The result was a 52,074-byte PDF, accepted. We don't publish the note, the file or the handle's contact.
- **The host held only ciphertext.** @acme's 3 KB role brief is stored at ref `98af0b6fb05dfd088dd9af467e8990a2`. `GET /api/file?ref=…` returns 131,100 bytes: the IV and tag around one 128 KiB step. The first 16 bytes of its SHA-256 equal the ref, and there is no `%PDF` header to read.
- **Both notes paid the same fee, to the speck.** A note is a fixed 256 bytes on chain, whatever it says.

Two honest notes:
- **Four of these hashes are not in our own records**: the browser's `admit`, seal, `confirm` and note. We found them by scanning Preview blocks 290,200 to 292,110 for calls on the room. Block 291,400 also holds an `admit` (`5efb2824002c91d10655ed5670de1abcf61d62024d6b189bc0c7a40b0d6c82d9`). That one is a hidden test seat we used to check sign-out and restore against a real member key, so the room has 26 members, not 25.
- **Timing gives this match away again.** A new member joined a quiet room, and a match and two notes followed within about two hours. The file host also saw when each file was uploaded, and from which address, a moment before each `leaveNote`. Both are limits we already state: [L4](THREAT-MODEL.md#l4-small-rooms-and-timing) and [Attachments](THREAT-MODEL.md#attachments) in the threat model.


### Stamps: a seventh circuit on the live v2 room

On 27 Nov 2026 the v2 room gained a `stamp` circuit without being redeployed. One maintenance transaction, signed by the contract's maintenance key (the deployer holds it), inserted the circuit's verifier key. The address, the 26 members, the 3 matches and every note stayed as they were, and the six existing circuits kept their exact verifier keys. Then @acme stamped the role brief it had sent @dappest. We checked both rows on the indexer with the query in [step 2](#2-look-up-our-transactions-on-the-preview-indexer-1-minute). Both show `SUCCESS`.

| Block | Time (UTC) | What | Tx hash | Fee (specks) | ≈ DUST | Proving |
|---|---|---|---|---|---|---|
| 293,463 | 11:03 | Upgrade: insert the verifier key for `stamp` (a `ContractUpdate`; maintenance counter 0 → 1) | `8b00268b30060a987a0ec2d4135be60e0c28a4e84c6503a35d0074a9e6af84f0` | 917,881,371,428,572 | 0.92 | — |
| 293,509 | 11:07 | `stamp`: @acme stamps its role brief for its match with @dappest | `000a5ff01aa9cc4d446d41924454f0e08ecacbd7d6105c9e1a7a906d0dbd00ba` | 257,618,057,142,858 | 0.26 | 0.8 s |

What we checked:
- **The old circuits are unchanged, byte for byte.** The new build (Compact 0.36.1) gives the same ZKIR, prover key and verifier key for all six existing circuits as the deployed v2 build: 24 files, compared with `cmp`. The ledger layout in `contract-info.json` is unchanged too. `stamp` adds no ledger field: stamps live in the `notes` map under their own domain tag.
- **Before sending.** `npm run stamp:upgrade -- --dry-run` found that the six verifier keys on chain equal the local ones (`verifyContractState` agrees). It also found that the deployer's maintenance key is the committee's only key (threshold 1, counter 0).
- **After.** The contract has seven entry points, and all seven keys equal the local build. The maintenance counter is 1. `npm run room:act -- --status acme` with the new build reads 26 members, 14 seals and 3 matches, and acme's match and notes as before.
- **The stamp is there, for that file only.** `npm run stamp -- --as acme --for dappest --file <brief> --verify` found @acme's stamp in block 293,509 (11:07:48 UTC), and none by @dappest. The same check found nothing for a different digest, or for the brief with its last byte removed (exit code 1). A second stamp of the same file was refused ("already stamped") before the wallet opened.
- **Only the pair can run this check.** A stamp sits at `H(8, s, author, SHA-256(file))`, and computing that needs the pair secret `s`. We ran the check with @acme's key. @dappest can run it with theirs.

Two honest notes:
- **This stamp is visibly tied to this match.** A `stamp` call discloses the pair's match id, as `leaveNote` does, and this match's `confirm` is in the table above. So anyone can tell that someone in the @dappest–@acme match stamped a file at 11:07. They can't tell who, or which file: we don't publish the file or its digest.
- **The upgrade used the deployer's maintenance key.** The same key can add, replace or remove circuits. See [Stamps in the threat model](THREAT-MODEL.md#stamps).

The stamp call took 129 s end to end. The proof took 0.8 s; most of the rest was the wallet balancing the fee, and it logged a sync error along the way.

---

## Where each claim is tested

| Claim | Test (file) |
|---|---|
| A match needs both seals; the v1 forgery fails | `v2 refuses the v1 forged match: …` and `v2 refuses the forged answer through respond() too, …` (`cleave.sim.test.ts`). The `forged answers` block (`attacks.sim.test.ts`). |
| Matches are exactly the mutual pairs, in random rooms, including when every one-sided sealer tries to forge | `random rooms: matches are exactly the mutual pairs` (`property.sim.test.ts`) |
| A lone target or bystander finds no trace of a seal that was not returned | `A → B alone: no match, and B learns only that someone signalled, never who` (`cleave.sim.test.ts`); `shows nobody a trace of a seal they did not return` (`privacy.sim.test.ts`) |
| No secret key, one-time key, shared point, admin secret or note text in public state | `holds no secret key, ephemeral, shared point, admin secret or note text anywhere in public state` (`privacy.sim.test.ts`) |
| Padding answers look like real ones | `padding answers have the same form as real ones, …` (`privacy.sim.test.ts`) |
| The limit is real: a target working with a helper can test a seal | `a target working with another admirer of the same person can tell that person sealed for them` (`privacy.sim.test.ts`) |
| 8 seals per key, one per person, none for yourself | the `seal limits` block (`attacks.sim.test.ts`); `a member has 8 signal slots, …` (`cleave.sim.test.ts`) |
| The holes found before deploying v2 stay closed | all of `v2-fixes.sim.test.ts` |
| Notes: only the pair can find and read them, at a fixed size | `stores notes at a fixed size that only the pair can find and read` (`privacy.sim.test.ts`); the `sealed notes` block (`codec.test.ts`) |
| Profile decoding never throws on bad bytes | `profile decoding never throws` (`codec.test.ts`) |
| Conversations: both members derive the same relay key and the same two message keys, and a third member opens nothing in their thread | the `chat keys` block, including `keeps a third member out: Carol's keys open nothing in Alice and Bob's thread` (`chat.test.ts`) |
| Conversations: a relay can't forge or alter a message, and nothing malformed reaches the app | the `openChat refuses` block: a changed id, a bad signature, one flipped bit even re-signed, ciphertext moved under another `d` tag, another pair's key, and things that are not events at all, without throwing. `drops a forged copy that arrives first, still delivers the real event, …` (`chat.test.ts`) |
| Conversations: a relay learns a message's size only to 256 bytes, and a gap in a thread shows | the `padding` block; `counts the seq numbers each side is missing` and `keeps the same seq from two devices and does not count it as missing` (`chat.test.ts`) |
| Conversations: a hostile relay can't freeze the app, and a flapping one isn't redialed every second | `cuts off a relay that floods forged events after STRIKES_MAX, …`, `a relay that accepts, answers and hangs up is not redialed every second`, `probes a silent relay, …` and `asks again after the relay ends a subscription (CLOSED), …` (`chat.test.ts`) |
| Conversations: a message your match planted as yours can't stop you sending, and a late or removed message isn't silently lost | `a message the other member wrote as you` (`chat.test.ts`); `counts a message that arrives late as unread, …` and `after a reload, counts a message removed from the relays as missing, …` (`chatbook.test.ts`) |
| Conversations: events follow NIP-01 and BIP-340, so public relays accept them | `serializes as NIP-01 says and hashes that to the id`, `agrees with the BIP-340 test vector 0 (the signature scheme underneath)` and `makes a NIP-78 event: kind 30078, …` (`chat.test.ts`) |
| A stamp needs a recorded match, is written under the caller's own key, and happens once per file and author | the `stamp` block (`stamp.sim.test.ts`) |
| A stamp transaction shows only the match id, the stamp index and a fixed marker: never the digest, a key, a profile key or a nullifier | `shows exactly the pair's match id, the stamp index and the marker: …` (`stamp.sim.test.ts`) |
| Stamps don't disturb notes, counters or other pairs | `changes no counter and leaves the pair's notes alone, …`, `a member of a different match cannot stamp for either pair` (`stamp.sim.test.ts`) |
