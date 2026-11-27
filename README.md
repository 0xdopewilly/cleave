# Cleave

[![CI](https://github.com/0xdopewilly/cleave/actions/workflows/ci.yml/badge.svg)](https://github.com/0xdopewilly/cleave/actions/workflows/ci.yml)

*cleave (v.): to split apart; to cling together.*

**Shoot your shot. If it isn't mutual, nobody ever knows.**

> ## For judges
>
> **What it is:** double-blind interest matching on Midnight. You seal for someone. If they seal for you too, you both find out. If they don't, nobody learns that you asked.
>
> - **App:** https://cleave-midnight.vercel.app/app. The Sandbox runs the compiled v2 contract in your browser, with no wallet.
> - **Video:** [[VIDEO LINK — to be added]]
> - **Verify in 5 minutes** ([EVIDENCE.md](EVIDENCE.md) has every command):
>   1. `npm ci && npm run compile:fast && npm test` runs 144 tests against the compiled contract. You need no chain or wallet, only the Compact toolchain 0.36.1.
>   2. Paste one `curl` to look up our human-in-the-loop match on Preview: 6 transactions, from `admit` at block 282,684 to `confirm` at block 282,844 (fee 0.397 DUST). This is contract v1, now superseded.
>   3. Open the app, seal for someone, switch seats, and seal back.
> - **Read next:**
>   - [EVIDENCE.md](EVIDENCE.md): transactions, fees and the commands to re-run them.
>   - [THREAT-MODEL.md](THREAT-MODEL.md): 8 attackers, what each can and can't do and why, and the limits we don't defend.
>   - [BUSINESS.md](BUSINESS.md): who pays and why.
>
> **What changed in Wave 3: v1 → v2**
>
> | | v1 | v2 |
> |---|---|---|
> | Circuits | 4 | 6 (adds `setProfile` and `leaveNote`) |
> | Bugs found in our own code | — | 1 critical in v1: a forged one-sided match. Then 5 more in v2 before deploying (1 critical, 2 high, 1 medium, 1 low), found by 3 separate attack reviews. All are fixed, each with a regression test. |
> | Limits we can't fix yet, written down | a short list | 11, in [THREAT-MODEL.md](THREAT-MODEL.md#deliberately-not-defended-and-limits) |
> | Tests | 10, in 1 file | 144, in 8 files (simulator, property, privacy, attacks, v2 fixes, SDK, codec, attachments), plus CI on every push |
> | Membership proofs | current root only, so any join broke proofs in flight | past roots stay valid |
> | Product | handles only | public profiles, a sealed note after a match (with an optional PDF or Word file, such as a resume), a 24-person demo cast |
>
> **v2 on Preview:** room `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`, seeded with 24 members, 12 seals, 2 matches and 4 encrypted notes in 43 transactions ([EVIDENCE.md](EVIDENCE.md#v2-on-preview)).
>
> **Pending:**
> - A human-in-the-loop match on the v2 room (the v1 one is in EVIDENCE.md).
> - The video.

Cleave is double-blind interest matching on [Midnight](https://midnight.network). You seal half of a signal for someone. It goes on a public chain, but nobody can read it, including the person it's for. If they never seal theirs, nothing ever happens. If they do, the two halves fit, and only the two of you can tell who it was between.

The flagship use is **hiring**: you can tell three companies you're open, and your boss can't find out you looked. The same protocol works for co-founders, acquisitions ("would you sell?"), investors, and old colleagues who might want to work together again. These are all rooms where asking first costs something.

- **Live site:** https://cleave-midnight.vercel.app. The app is at [`/app`](https://cleave-midnight.vercel.app/app), the docs at [`/docs`](https://cleave-midnight.vercel.app/docs) and the deck at [`/deck`](https://cleave-midnight.vercel.app/deck).
- **Sandbox:** the compiled contract runs in your browser through `compact-runtime`. No wallet needed.
- **Live:** [`/app?mode=live`](https://cleave-midnight.vercel.app/app?mode=live) runs the **open room** on Preview. Connect Lace, pick a handle, join and seal. Every move is a real proof and a real transaction. The open room's operator key is public, `sha256("cleave:open-room:v2")`, so anyone can admit themselves. Real rooms keep it private, and the contract is the same. The v2 room is `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`.
- **On Preview today (v1, superseded):**
  - the first contract, `84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a`;
  - the v1 open room, `55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90`.

  Both have the bugs that v2 fixes. Don't use them for anything real.
- **Built for:** Midnight Buildathon on AKINDO, Wave 3. This is a new project, and all of it was built during Wave 3.

---

## Why the obvious design fails

The textbook approach gives both people the same Diffie-Hellman secret `s = skA·pkB = skB·pkA` and posts a tag `H(s)`. When both sides post it, it's a match. The problem is that **the target can compute `H(skB·pkX)` for every member X** and check whether the tag is already on the ledger. That reveals who likes them before they commit to anything. More generally, any scheme where the second signal alone completes the match leaks this way, because the target can simulate their own signal offline and check whether it would match.

Cleave is built so that **a target acting alone learns how many people sealed for them, never who**. "Acting alone" matters. See [the limits](#what-it-does-not-hide).

## How it works

```
 A seals for B                B (any time later)              A's client (auto-sync)
 ─────────────                ──────────────────              ──────────────────────
 picks one-time e ≠ 0         scans the inbox with skB:       sees B's answer to E
 posts envelope E = e·G       "2 entries are for me"          proves it sealed for B and
 tag H(1, e·pkB) → inbox      (not who)                       knows e for that envelope
 spends slot + pair           if B seals for A, B also        posts match id H(5, s)
 nullifiers                   answers every entry X           only A and B can tell
 answers its own inbox        addressed to B with             who it is between
 entries for (A,B)            H(2, X, skB·X, s)
```

1. **Seal.** The sender proves in zero knowledge that they are in the member tree, without saying which leaf, and that the target is too. They spend one of eight slot nullifiers and a per-pair nullifier, and post a stealth envelope that only the target can find.
2. **Silence.** The target's client finds envelopes addressed to them with `H(1, skB·E)`. That gives a count and nothing more. If they never seal back, nothing else happens.
3. **Match.** When the second person seals, they answer every envelope addressed to them with `H(2, X, sk·X, s)`, keyed to the pair they are sealing for. The answer names the envelope `X` it answers. That is what stops the v1 forgery ([THREAT-MODEL.md](THREAT-MODEL.md#e1-a-member-could-forge-a-one-sided-match-critical-v1)). The member who shares `s` sees the answer and runs `confirm`. That circuit proves the caller sealed for the target, knows the envelope's one-time key, and that the target answered it. Then it records `H(5, s)`. The match lands no matter who sealed first. If the seals cross, `respond` catches the late one.
4. **Note.** After a match, each side can leave one note (text plus a way to reach them). It is encrypted for the pair and stored at an index only the pair can compute.
5. **Attachment.** A note can carry one PDF or Word file of up to 2 MB, such as a resume. It stays on your device until you send the note after a match. Then it is sealed for the pair, padded to 128 KiB steps and parked with a file host, and the note holds its hash, so nobody can swap it ([THREAT-MODEL.md](THREAT-MODEL.md#attachments)).

### What each seat can see

| | You | Them (the target) | The chain | Everyone else |
|---|---|---|---|---|
| You sealed for @acme | yes | "someone did", plus a count | an envelope point and tag | "a member sealed for someone" |
| Who sealed for you | a count only | — | unlinkable tags | — |
| You and @acme both sealed | ✓ @acme | ✓ you | a match id, linked to the two seal transactions | "a match happened" |
| Interest that was never returned | only you | **not alone**. With a second key or a helper, they can test it ([L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal)). | not readable | not readable |
| Which member acted | you | unknown | a membership proof | unknown, except by timing ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)) |
| Your membership and profile | yes | public | directory entry, tree leaf, profile | public |

### What it does not hide

- **Which circuit ran, and when.** The app's **Ledger feed shows each transaction's circuit, block and public bytes**, so in a quiet room it is easy to see "someone joined, then a seal landed". An earlier version of this README said the interface showed only aggregate counters. That was wrong.
- **Handles and profiles.** These are public by design, so members have someone to pick.
- **Which two seals became a match**, and which `respond` serves which seal. `respond` and `confirm` disclose the caller's pair nullifier ([L3](THREAT-MODEL.md#l3-transactions-link-to-each-other)). This links transactions to each other, not to names.
- **Counts.** Members, seals and matches are public. Each member also sees how many envelopes they received.
- **One-sided interest, against a target who has help.** A target working with a second key, or with anyone who sealed for the same person, can test whether that person sealed for them. In the open room anyone can make a second key, so there the promise holds only against a target acting alone ([L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal)).
- **First to learn.** A modified client can seal back, read the other side's answer, and hold back its own ([L2](THREAT-MODEL.md#l2-the-first-to-learn-can-hold-back)).
- **That a file was sent, from the file host.** The host can't read a sealed file or tie it to a person, but it sees its size to the nearest 128 KiB and when it was uploaded, moments before the note transaction. It can also withhold a file, and files expire after 90 days ([Attachments](THREAT-MODEL.md#attachments)).

## Midnight integration

The contract is [`contract/cleave.compact`](contract/cleave.compact): Compact language 0.28, toolchain 0.36.1, ledger 9, `version = 2`. The v1 contract was called `mutual`. Its source is `contract/mutual.compact` in the git history.

| Midnight feature | How Cleave uses it |
|---|---|
| **Dual ledger and witnesses** | The secret scalar, target, one-time key, slot, incoming entries and member path are all witnesses, and they never leave the device. Only tags, nullifiers, envelope points, match ids, profiles and encrypted notes are `disclose`d. |
| **Jubjub curve in-circuit** (`ecMulGenerator`, `ecMul`, `jubjubPointX/Y`) | Members are Jubjub keys, and envelopes are `e·G`. Shared points are computed in the circuit, so authorship and answers are *proven*, not trusted. |
| **`HistoricMerkleTree<10, JubjubPoint>`** with `merkleTreePathRoot` / `checkRoot` | Anonymous membership for both the sender and the target: "some admitted member" without saying which. Past roots stay valid, so someone joining while you prove doesn't break your seal. |
| **`Set` nullifiers** | Eight slot nullifiers per key limit seals. The pair nullifier `H(4, sk, target)` stops double sealing, and the target can't compute it. `respond` and `confirm` require it, so only the sealer can act on a seal. |
| **`Map` inbox, `Set` responses and matches, `Map` notes and profiles** | Stealth envelopes, answers that name their envelope, match ids, notes at pair-only indexes, and public profiles. None of these holds a member key. |
| **`sealed ledger` admin and version** | Each room has an operator who admits members. The operator cannot see seals, but can admit extra keys ([THREAT-MODEL.md](THREAT-MODEL.md#4-the-operator-room-admin)). |
| **`Counter.lessThan`** | The 1,024-member cap check proves only a true/false result, so two joins at once both land. |
| **`transientHash` + `upgradeFromTransient`** | Hashes over field coordinates with domain tags 1–7. The proving backend can't hash a `JubjubPoint` directly. |
| **Proof server 9.0.2, Preview indexer v4, Lace DApp connector** | Real proofs on Preview. The site reads the contract state from the indexer and decodes it with the compiled `ledger()`. |

### Circuits

| Circuit | Prover key | Proving (v2, Preview seed run) | Time to inclusion on Preview | Fee (v2) |
|---|---|---|---|---|
| `admit` | 24.6 MB | 4.6–5.0 s (9.6 s cold) | ~22–24 s | 0.21 DUST |
| `signal` | 24.7 MB | 5.3–6.1 s | ~24 s | 0.24–0.53 DUST |
| `respond` | 4.2 MB | 1.6 s | ~24 s | 0.23 DUST |
| `confirm` | 4.2 MB | 1.3–1.4 s | ~22–24 s | 0.31 DUST |
| `leaveNote` | 2.1 MB | 0.8 s | ~17–19 s | 0.65 DUST |
| `setProfile` | 2.1 MB | not yet run on Preview | | |

Measured by `npm run room:preview` on 2026-11-27 (codespace proof server); every row's transaction is in [EVIDENCE.md](EVIDENCE.md#v2-on-preview). v1's answer and confirm proofs used 12.3 MB keys; v2's are 4.2 MB, about 3× faster to prove. The prover keys for all six v2 circuits add up to about 62 MB.

## Proof on Preview

[EVIDENCE.md](EVIDENCE.md) has the full tables, fees and the commands to check them. In short, on **v1**:
- **A human-in-the-loop match in the open room.** A person joined and sealed from a browser through Lace. A cast member sealed back. The browser recorded the match: `admit` 282,684 → `signal` 282,701 → `signal` 282,739 → `respond` 282,743 and 282,747 → `confirm` 282,844 (0.397 DUST).
- **A scripted real-proof match on the first contract** (`npm run e2e:preview`): blocks 277,509, 277,513 and 277,517. All 11 checks passed, including that a bystander saw nothing and that a forged `confirm` was refused.

On **v2**: the open room `7e1651b9…393a` was deployed at block 287,005 and seeded with 43 real transactions, ending with two matches and four encrypted notes (blocks 287,164–287,180). See [EVIDENCE.md](EVIDENCE.md#v2-on-preview).

## Tests

144 tests in [`src/test/`](src/test). They run the compiled contract with `compact-runtime`, with no proof server, node or indexer.

| File | Covers |
|---|---|
| `cleave.sim.test.ts` | The protocol end to end: admin gating, one-sided silence, matches for the pair only, crossing seals, the v1 forgery refused, rate limits, unlinkability, profiles, notes |
| `attacks.sim.test.ts` | One test per assert: who may seal, seal limits, forged answers, forged confirms, notes outside a match, profile writes |
| `v2-fixes.sim.test.ts` | Regression tests for the five holes our review found before deploying v2 |
| `property.sim.test.ts` | Random rooms: matches are exactly the mutual pairs, including when every one-sided sealer tries to forge |
| `privacy.sim.test.ts` | No secret anywhere in public state; padding answers look real; the [L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal) limit shown as real |
| `sdk.test.ts`, `codec.test.ts` | SDK helpers; profile and note encoding, including 500 random byte strings that must decode without throwing |

```
npm run compile        # or compile:fast (no ZK keys) for the simulator only
npm test               # 144 passing
```

CI ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) compiles with Compact 0.36.1, then type-checks, runs the tests and type-checks the UI on every push.

## Run it

**Prerequisites:**
- Node 22.12+ (developed on 24).
- Compact toolchain **0.36.1** (`compact update 0.36.1`).
- Docker, for `midnightntwrk/proof-server:9.0.2`.
- The Lace extension set to **Preview**, with its proof server at `http://localhost:6300`.

```
npm install
npm run compile
npm test

# Preview (wallet seed and secrets go in .env.preview, which is gitignored)
npm run new:deployer      # prints an address for the faucet
npm run fund:preview      # waits for tNIGHT, registers DUST, waits for enough
npm run deploy:preview    # deploy and admit the demo directory
npm run e2e:preview       # real-proof match plus the privacy checks

# The open room (public operator key), seeded to mirror the Sandbox story
npm run room:preview
npm run room:act -- --as acme --seal <handle>   # a cast member seals back, on chain
npm run room:act -- --watch 10                  # keep the cast's clients answering and confirming for 10 minutes

# Site and app
cd ui && npm install && npm run dev     # http://localhost:5173, /app, /app?mode=live, /docs, /deck
```

## Layout

```
contract/cleave.compact     the contract (v2)
contract/witnesses.ts       private inputs (browser-safe)
src/cleave.ts               SDK: keys, inbox scan, prepare signal/respond/confirm/note, pendingActions, isMutual
src/profile.ts              public profiles: 256 bytes on chain, encode/decode
src/note.ts                 sealed notes: AES-GCM for the pair, 256 bytes on chain
src/file.ts, file-format.ts sealed attachments: PDF or .docx up to 2 MB, padded and AES-GCM for the pair
src/room-public.ts          the open room's name, label, demo cast and seed story
src/session.ts, wallet.ts   Preview providers (proof server with 429 retry, level private state)
scripts/                    deployer wallet, funding, deploy, real-proof e2e, open room
src/test/                   simulator harness and tests
deployments/preview.json         v1 first contract: deployment and real-proof e2e record (no secrets)
deployments/preview-room-v1.json v1 open room: deployment, cast, seeds and acts (no secrets)
ui/src/app/engine/          Sandbox engine (compact-runtime) and Live engine (Lace DApp connector, Midnight.js 5)
ui/                         landing page, app, docs and deck (Vite + React + Motion)
ui/api/file.ts              the file host at /api/file: stores sealed files by hash (private Vercel Blob, 90 days)
THREAT-MODEL.md, EVIDENCE.md, BUSINESS.md
```

## The interface

The UI is set in Funnel Display, Funnel Sans and Geist Mono, with Day and Night themes and one accent colour, vermilion.
- **The hero:** the wordmark is cut along its middle. The halves lock together as you scroll, and a vermilion seam runs along the cut.
- **"Show chain":** re-renders any screen as the ledger sees it.
- **Hold to seal:** sealing is press-and-hold, because it can't be undone.
- **Ledger feed:** shows exactly what the chain recorded, one transaction at a time, with its circuit and block. That is honest, but it also makes timing easy to read in a quiet room ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)).

## Limits and next steps

The full list, with the reason for each, is in [THREAT-MODEL.md](THREAT-MODEL.md#deliberately-not-defended-and-limits). The main ones:
- **One-sided interest is hidden from a target acting alone, not from a coalition.** Closed rooms with one verified key per person narrow this. Closing it fully needs a different primitive, such as MPC, threshold encryption or a trusted enclave.
- **The open room admits anyone.** It is a demo. Real rooms keep the admin secret private.
- **Transactions link to each other, and timing in a small room can name a sender.** Next steps: batching, random delays, cover traffic, and proving the pair nullifier by Merkle membership instead of disclosing it.
- **Admission trusts the room operator.** Next step: credential-based self-admission, such as proof of an email domain or a signed attestation.
- **Keys sit in plain text in browser storage, and a lost key can't be recovered.** Next steps: passphrase-wrapped storage, and rebuilding your seal list from the key alone.
- **`transientHash` values aren't guaranteed stable across network upgrades.** The fix is moving to `persistentHash` over field encodings.
- **A match takes three transactions**, about 75 s on Preview. The client syncs in the background.
- **Members need Lace and a local proof server today.** Next steps: operator-sponsored fees and in-browser proving.

## Licence

Apache-2.0. Built on Midnight.
