# Cleave

*cleave (v.): to split apart; to cling together.*

**Shoot your shot. If it isn't mutual, nobody ever knows.**

Cleave is double-blind interest matching on [Midnight](https://midnight.network). You seal half of a signal for someone. It goes on a public chain, but nobody can read it, including the person it's for. If they never seal theirs, nothing ever happens. If they do, the two halves fit, and only the two of you can tell.

The flagship room is **hiring**. You can tell three companies you're open, and your boss can never find out you looked. The same protocol works for co-founders, acquisitions ("would you sell?"), investors, and old colleagues who might want to work together again. These are all rooms where asking first costs something.

- **Contract on Midnight Preview:** `84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a`. A real-proof end-to-end match passed all 11 checks ([below](#proof-on-preview)).
- **Live site:** https://cleave-midnight.vercel.app. The app is at [`/app`](https://cleave-midnight.vercel.app/app) and the deck at [`/deck`](https://cleave-midnight.vercel.app/deck).
- **Sandbox:** the compiled contract runs in your browser through `compact-runtime`. No wallet needed.
- **Live:** [`/app?mode=live`](https://cleave-midnight.vercel.app/app?mode=live) runs the **open room** on Preview, `55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90`. Connect Lace, pick a handle, join, and seal. Every move is a real proof and a real transaction. The open room's operator key is public, `sha256("mutual:open-room:v1")`, so anyone can admit themselves. Real rooms keep it private, and the contract is the same.
- **Built for:** Midnight Buildathon on AKINDO, Wave 3. This is a new project, and all of it was built during Wave 3.

---

## Why the obvious design fails

The textbook approach gives both people the same Diffie-Hellman secret `s = skA·pkB = skB·pkA` and posts a tag `H(s)`. When both sides post it, it's a match. The problem is that **the target can compute `H(skB·pkX)` for every member X** and check whether the tag is already on the ledger. That reveals who likes them before they commit to anything. More generally, any scheme where the second signal alone completes the match leaks this way, because the target can simulate their own signal offline and check whether it would match.

Cleave is built so that **the target learns how many people signalled them, never who**.

## How it works

```
 A seals for B                B (any time later)              A's client (auto-sync)
 ─────────────                ──────────────────              ──────────────────────
 picks one-time e             scans the inbox with skB:       sees B's response for (A,B)
 posts envelope E = e·G       "2 entries are for me"          proves it authored E for B
 tag H(1, e·pkB) → inbox      (not who)                       posts match id H(5, s)
 spends slot + pair           if B seals for A, B also         only A and B can recognise it
 nullifiers                   answers every entry addressed
 answers its own inbox        to B with H(2, skB·X, s_AB)
 entries for (A,B)            (meaningful only to A)
```

1. **Seal.** The sender proves in zero knowledge that they're in the member tree, without saying which leaf, and that the target is too. They spend one of eight slot nullifiers and a per-pair nullifier, and post a stealth envelope that only the target can find.
2. **Silence.** The target's client finds envelopes addressed to them with `H(1, skB·E)`. That gives a count and nothing more. If they never seal back, that's the end of it, forever.
3. **Match.** When the second person seals, they answer every envelope addressed to them with `H(2, sk·X, s)`, keyed to the pair they're sealing for. An answer only means something to the one member who shares `s`. That member's client sees it and runs `confirm`, which proves it authored the envelope and that the other side answered it. Then it records `H(5, s)`. The match lands no matter who sealed first. If the signals cross, `respond` catches the late one.

### What each seat can see

| | You | Them (the target) | The chain | Everyone else |
|---|---|---|---|---|
| You sealed for @acme | yes | "someone did", plus a count | an envelope point and tag | "a member did something" |
| Who sealed for you | a count only | — | unlinkable tags | — |
| You and @acme both sealed | ✓ @acme | ✓ you | a match id | "a match happened" |
| Interest that was never returned | only you | **never** | **never** | **never** |
| Which member acted | you | unknown | a membership proof | unknown |
| Your membership | yes | your handle is in the directory | directory entry and tree leaf | your handle is in the directory |

**What it does not hide (honest list):**
- Which circuit ran (`signal`, `respond` or `confirm`) and when.
- Directory handles, which are public by design so members have someone to pick.
- The count of envelopes addressed to a member, visible to that member only.

Timing correlation is possible: "an envelope appeared, then a respond followed". The UI only shows aggregate counters refreshed on an interval, never single events.

## Midnight integration

The contract is [`contract/mutual.compact`](contract/mutual.compact) (Compact 0.28, toolchain 0.36.1, ledger 9). It keeps its working name, `mutual`, because its domain-separation tags are fixed on chain.

| Midnight feature | How Cleave uses it |
|---|---|
| **Dual ledger and witnesses** | Secret scalar, target, one-time key, slot and incoming entries are all witnesses. They never leave the device. Only tags, nullifiers, envelope points and match ids are `disclose`d. |
| **Jubjub curve in-circuit** (`ecMulGenerator`, `ecMul`, `jubjubPointX/Y`) | Members are Jubjub keys. Envelopes are `e·G`. Shared points are computed in the circuit, so authorship and responses are *proven*, not trusted. |
| **`MerkleTree<10, JubjubPoint>` with `merkleTreePathRoot` / `checkRoot`** | Anonymous membership for both the sender and the target. It proves "some admitted member" without saying which. |
| **`Set` nullifiers** | Eight slot nullifiers per member rate-limit fishing. The pair nullifier `H(4, sk, target)` stops double-sealing and can't be computed by the target. |
| **`Map` inbox / `Set` responses / `Set` matches** | Stealth envelopes, pair-keyed answers and match ids. None of them is linkable to a member. |
| **`sealed ledger` admin** | Each room has an operator who admits verified members. The operator sees the directory and nothing else. |
| **`transientHash` + `upgradeFromTransient`** | Hashes over field coordinates. The proving backend can't hash a `JubjubPoint` directly, so points are hashed by their affine coordinates with domain tags 1–5. |
| **Proof server 9.0.2, Preview indexer v4, Lace DApp connector** | Real proofs on Preview. The site reads the contract state from the indexer and decodes it with the compiled `ledger()`. |

### Circuits

| Circuit | k | Prover key | Proving time (proof server, 4 vCPU) | Time to inclusion on Preview |
|---|---|---|---|---|
| `admit` | 13 | 12.3 MB | 2.7–3.2 s | ~24 s |
| `signal` | 14 | 24.7 MB | 5.6–6.5 s | ~24–27 s |
| `respond` | 13 | 12.3 MB | — | — |
| `confirm` | 13 | 12.3 MB | 3.2 s | ~24 s |

## Proof on Preview

The contract `84310b58…472a` was deployed at block 277,474 (tx `346e7d76…b8dd`) and five members were admitted. Then a real-proof run:

| Step | Tx hash | Block | Proving |
|---|---|---|---|
| alice seals for acme | `3abc4ab81f6ca8a23b43ac392bae2b293ba3dbede96a0db6d95219d7ee9b8c9c` | 277,509 | 6.5 s |
| acme seals for alice (and answers alice's envelope in the same tx) | `9355d771c619bfaa4c222539e283130a202180d583636c43dcf53d597287b779` | 277,513 | 5.6 s |
| alice's client sees the answer and confirms | `8da10d944ca5931cadcdc8f7e3fc9d0e5e96c32e59fe529fdf5dbac8af5395ce` | 277,517 | 3.2 s |

All 11 checks passed:
- One-sided means no match.
- acme's admirer count went from 0 to 1.
- carol saw nothing new.
- None of the 9 new ledger values contain a member key.
- The match is visible to alice and acme and invisible to carol.
- carol's forged `confirm` was rejected with `failed assert: No such signal`.

The full record is in [`deployments/preview.json`](deployments/preview.json).

## Tests

10 simulator tests in [`src/test/mutual.sim.test.ts`](src/test/mutual.sim.test.ts) run the compiled contract with `compact-runtime`. They need no proof server, node or indexer. They cover:
- Admin gating and duplicate handles. Non-members, non-member targets and signalling yourself are all rejected.
- A one-sided signal leaks nothing that the target or a bystander could compute.
- A mutual match is visible only to the pair, and a replay gives "Already matched".
- Signals that cross still match after one `respond`.
- Another member's envelope answered on the wrong pair's channel doesn't match.
- Duplicate pairs are rejected. The 8-slot rate limit can't be reused or exceeded.
- Signals from the same member are unlinkable to each other.

```
npm run compile        # or compile:fast (no ZK keys) for the simulator only
npm test               # 10 passing
```

## Run it

**Prerequisites:** Node 22.12+ (developed on 24), Compact toolchain **0.36.1** (`compact update 0.36.1`), Docker for `midnightntwrk/proof-server:9.0.2`, and the Lace extension set to **Preview** with its proof server at `http://localhost:6300`.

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
cd ui && npm install && npm run dev     # http://localhost:5173, /app, /app?mode=live, /deck
```

## Layout

```
contract/mutual.compact     the contract
contract/witnesses.ts       private inputs (browser-safe)
src/mutual.ts               SDK: keys, inbox scan, prepare signal/respond/confirm, pendingActions
src/session.ts, wallet.ts   Preview providers (proof server with 429 retry, level private state)
scripts/                    deployer wallet, funding, deploy, real-proof e2e
src/test/                   simulator harness and tests
deployments/preview.json    first contract: deployment and real-proof e2e record (no secrets)
deployments/preview-room.json  the open room: deployment, cast and seed transactions (no secrets)
ui/src/app/engine/          Sandbox engine (compact-runtime) and Live engine (Lace DApp connector, Midnight.js 5)
ui/                         landing page and app (Vite + React + Motion)
```

## The interface

The UI is designed as a printed quarterly in paper and ink, set in Newsreader, Martian Mono, Mona Sans and Redaction, with one accent colour, vermilion, which only ever means *mutual*.
- **The chirograph:** the hero is a medieval contract cut along a jagged seam. Its teeth come from a commitment's bytes, and the halves lock together as you scroll.
- **"Show chain":** re-renders any screen as the ledger sees it.
- **Hold to seal:** sealing is press-and-hold because it can't be undone.
- **Ledger feed:** the app's feed shows exactly what the chain recorded.

## Limits and next steps

- `transientHash` values aren't guaranteed stable across network upgrades. A ledger upgrade could make stored tags unrecomputable. Moving to `persistentHash` over field encodings is the fix.
- Admission trusts the room operator. Next steps are credential-based self-admission, such as a proof of an email domain or a signed attestation.
- A match takes three transactions (about 75 s on Preview). The client auto-syncs in the background.
- Next: an encrypted contact exchange after a match, opened with the shared point `s`.

## Licence

Apache-2.0. Built on Midnight.
