# Cleave

*cleave (v.): to split apart; to cling together.*

![Cleave. Shoot your shot. If it isn't mutual, nobody ever knows. Double-blind interest matching on Midnight.](docs/media/banner.png)

**[App](https://cleave-midnight.vercel.app/app) · [Film (5 min)](https://youtu.be/IZ3ViNP6Efk) · [Docs](https://cleave-midnight.vercel.app/docs) · [Deck](https://cleave-midnight.vercel.app/deck) · [Evidence](EVIDENCE.md) · [Threat model](THREAT-MODEL.md)**

[![CI](https://github.com/0xdopewilly/cleave/actions/workflows/ci.yml/badge.svg)](https://github.com/0xdopewilly/cleave/actions/workflows/ci.yml) [![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue)](LICENSE) [![Midnight Preview](https://img.shields.io/badge/Midnight-Preview-ff5a2e)](EVIDENCE.md#v2-on-preview) [![Tests: 299 passing](https://img.shields.io/badge/tests-299%20passing-brightgreen)](src/test)

## For judges

**Cleave is double-blind interest matching on Midnight.** You seal for someone. If they seal for you too, you both find out. If they don't, nobody learns that you asked.

It runs on Midnight Preview. The v2 room has 7 circuits, 26 members and 3 matches, and every transaction we cite is in [EVIDENCE.md](EVIDENCE.md#v2-on-preview). Contract: `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`.

### Check it in 5 minutes

Three ways to check it. [EVIDENCE.md](EVIDENCE.md) has every command.

1. **Run the tests.** This runs 299 tests against the compiled contract and the client code. You need no chain or wallet, only the Compact toolchain 0.36.1.
   ```
   npm ci && npm run compile:fast && npm test
   ```
2. **Look up the transactions.** Paste [one `curl`](EVIDENCE.md#2-look-up-our-transactions-on-the-preview-indexer-1-minute) to look up our human match on the v2 room: a new member joins in the browser (block 290,758), seals, is sealed back, the match is confirmed, and both sides leave a note carrying a sealed file (block 292,098). Then the in-place upgrade that added `stamp` (block 293,463) and the first stamp (block 293,509).
3. **Open the app.** In [the app](https://cleave-midnight.vercel.app/app), seal for someone, switch seats, and seal back. Then open Messages. Then open **[Try to cheat](https://cleave-midnight.vercel.app/app?page=cheat)**: 8 real attacks against the real contract, run in your tab, each with the contract's exact answer. 5 are refused with their exact error, another pair's note can't be decrypted, and a target looking for who sealed for them gets a count and no names. The eighth is the known limit [L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal), shown honestly: it works, by design.

### What needs privacy, and what doesn't

| | Who can see it | Why |
|---|---|---|
| Who you sealed for | Only you. The other person learns it only by sealing for you too. | Asking first is the risk. A one-sided ask must leave no trace, even for the person it was about. |
| Who matched with whom | Only the two of them. Anyone can see that a match happened. | A room can show it is alive without showing who is talking. |
| Notes, files and messages after a match | Only the pair (encrypted under their shared secret). Outsiders see fixed-size ciphertext. | What comes next is between the two people. |
| A stamp of a file | Only the pair can tell who stamped which file. Anyone can see that someone in a match stamped something. | A record you choose to make, when deniable chat isn't enough. |
| Handles and profiles | Everyone in the room. | Public on purpose: you need someone to pick. |

### Where to look

| What | Where |
|---|---|
| The contract: 7 circuits, compiled in CI with Compact 0.36.1. Tags, nullifiers and match ids are hashes with domain tags 1–8. | [`contract/cleave.compact`](contract/cleave.compact) |
| Witnesses, the private inputs | [`contract/witnesses.ts`](contract/witnesses.ts) |
| 299 tests in 17 files that drive the compiled contract through the simulator | [`src/test/`](src/test) |
| The wallet through `window.midnight`, contract calls, the ledger read back | [`live.ts`](ui/src/app/engine/live.ts), [`ledger.ts`](ui/src/app/ledger.ts) |
| Transactions, fees and the commands to re-run them | [EVIDENCE.md](EVIDENCE.md) |
| 8 attackers, what each can and can't do, and the limits we don't defend | [THREAT-MODEL.md](THREAT-MODEL.md) |
| Who pays, who buys, and the pilots | [BUSINESS.md](BUSINESS.md) |

## The film

[![The Cleave launch film, 5 minutes. Opening frame: Every ask has a cost.](docs/media/film.jpg)](https://youtu.be/IZ3ViNP6Efk)

[The 5-minute launch film](https://youtu.be/IZ3ViNP6Efk): what Cleave is, a live match on Preview, Try to cheat, and the proof.

## The app

<table>
  <tr>
    <td width="50%" valign="top"><img src="docs/media/room.png" alt="The Room page in Night theme: a member search box, Open to chips with counts, and the first members of the demo cast, each with a Seal button." width="100%"><br><sub><b>Room.</b> Search and the Open to chips run on your device and send nothing.</sub></td>
    <td width="50%" valign="top"><img src="docs/media/match.png" alt="The match reveal: a vermilion disc, &quot;It's mutual.&quot;, @dappest and @acme joined by a line, and the buttons Open your notes and Back to the room." width="100%"><br><sub><b>It's mutual.</b> Both sealed, so both see it. Everyone else sees one more match id.</sub></td>
  </tr>
  <tr>
    <td width="50%" valign="top"><img src="docs/media/messages.png" alt="A conversation between @dappest and @acme: a message, then a reply from @acme carrying acme-role.pdf, with the line Stamped on chain by @acme and its block." width="100%"><br><sub><b>Messages.</b> Sealed for the pair and sent off chain. The file is stamped on chain by @acme.</sub></td>
    <td width="50%" valign="top"><img src="docs/media/cheat.png" alt="The Try to cheat page after Run all 8: 5 refused, 1 can't decrypt, 1 count only, 1 works by design. The first attack, Forge a one-sided match, is refused with failed assert: Not mutual (yet)." width="100%"><br><sub><b>Try to cheat.</b> After Run all 8: each attack gets the contract's exact answer.</sub></td>
  </tr>
</table>

The screenshots are from the Sandbox at [cleave-midnight.vercel.app/app](https://cleave-midnight.vercel.app/app), in the Night theme. The Sandbox runs the compiled v2 contract in your browser, with no wallet. Live connects a Midnight wallet through `window.midnight` (Lace, or any DApp connector v4 wallet), calls the contract and reads the ledger back.

In the app, you find people by search and Open to filters, or by a profile link (`/u/<handle>`, with a QR code for events). You seal with press-and-hold. After a match there is a sealed note with an optional PDF or Word file, free end-to-end encrypted messages, and an optional on-chain stamp. **Show chain** re-renders any screen as the ledger sees it, and **What is a room?** explains the room in one sheet.

**No wallet where none is needed.** Browsing the room, the Sandbox (the whole contract in your browser), conversations, and checking a stamp need no wallet and no DUST. A wallet is needed only to write to the chain: join, seal, leave a note, stamp. Your member key is not your wallet; the wallet only proves and pays the fee. So a room that pays its members' fees is the next step, not a redesign ([BUSINESS.md](BUSINESS.md)).

## What Cleave is

Cleave is double-blind interest matching on [Midnight](https://midnight.network). You seal half of a signal for someone. It goes on a public chain, but nobody can read it, including the person it's for. If they never seal theirs, nothing ever happens. If they do, the two halves fit, and only the two of you can tell who it was between.

The flagship use is **hiring**: you can tell three companies you're open, and your boss can't find out you looked. The same protocol works for co-founders, acquisitions ("would you sell?"), investors, and old colleagues who might want to work together again. These are all rooms where asking first costs something.

- **Live site:** https://cleave-midnight.vercel.app. The app is at [`/app`](https://cleave-midnight.vercel.app/app), the docs at [`/docs`](https://cleave-midnight.vercel.app/docs) and the deck at [`/deck`](https://cleave-midnight.vercel.app/deck).
- **Sandbox:** the compiled contract runs in your browser through `compact-runtime`. No wallet needed.
- **Live:** [`/app?mode=live`](https://cleave-midnight.vercel.app/app?mode=live) runs the **open room** on Preview. Connect Lace (or another Midnight wallet), pick a handle, join and seal. Every move is a real proof and a real transaction. The open room's operator key is public, `sha256("cleave:open-room:v2")`, so anyone can admit themselves. Real rooms keep it private, and the contract is the same. The v2 room is `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`.

## What changed in Wave 3

Cleave was built for the Midnight Buildathon on AKINDO, Wave 3. This is a new project, and all of it was built during Wave 3. It went from v1 to v2 within the wave:

| | v1 | v2 |
|---|---|---|
| Circuits | 4 | 7: adds `setProfile` and `leaveNote`, and `stamp`, added to the live room in place with one maintenance transaction |
| Bugs found in our own code | — | 1 critical in v1: a forged one-sided match. Then 5 more in v2 before deploying (1 critical, 2 high, 1 medium, 1 low), found by 3 separate attack reviews. All are fixed, each with a regression test. |
| Limits we can't fix yet, written down | a short list | 11, in [THREAT-MODEL.md](THREAT-MODEL.md#deliberately-not-defended-and-limits) |
| Tests | 10, in 1 file | 299, in 17 files (simulator, property, privacy, attacks, v2 fixes, seal recovery, SDK, codec, attachments, conversations, the app's conversation book, stamps, the app's stamp flow, the Try to cheat attacks), plus CI on every push |
| Membership proofs | current root only, so any join broke proofs in flight | past roots stay valid |
| Product | handles only | public profiles; member search with Open to filters; profile links (`/u/<handle>`) with a QR code; a sealed note after a match (with an optional PDF or Word file, such as a résumé); end-to-end encrypted conversations between matches; optional on-chain stamps for files; a 24-person demo cast |

**v2 on Preview:** room `7e1651b91961d22eca07fdd3b88d7ceaaccdebc6ff1cd83c0915c8f8e002393a`, seeded with 24 members, 12 seals, 2 matches and 4 encrypted notes in 43 transactions, then a human match with sealed files both ways, and the first stamp ([EVIDENCE.md](EVIDENCE.md#v2-on-preview)). It now has 26 members: the cast, the founder, and one hidden test seat.

**On Preview today (v1, superseded):**
- the first contract, `84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a`;
- the v1 open room, `55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90`.

Both have the bugs that v2 fixes. Don't use them for anything real.

---

## Why the obvious design fails

The textbook approach gives both people the same Diffie-Hellman secret `s = skA·pkB = skB·pkA` and posts a tag `H(s)`. When both sides post it, it's a match. The problem is that **the target can compute `H(skB·pkX)` for every member X** and check whether the tag is already on the ledger. That reveals who likes them before they commit to anything. More generally, any scheme where the second signal alone completes the match leaks this way, because the target can simulate their own signal offline and check whether it would match.

Cleave is built so that **a target acting alone learns how many people sealed for them, never who**. "Acting alone" matters. See [the limits](#what-it-does-not-hide).

## How it works

```mermaid
sequenceDiagram
    participant A as A (seals first)
    participant L as Midnight ledger
    participant B as B (the target)
    A->>L: signal: membership proofs, envelope E = e·G,<br/>slot and pair nullifiers
    L-->>B: B's client scans the inbox with skB:<br/>it finds a count, never who
    alt B never seals for A
        Note over A,B: Nothing else happens. Nobody learns that A asked.
    else B seals for A
        B->>L: signal: B's own seal, which also answers<br/>every envelope addressed to B, E included
        L-->>A: A's client sees B's answer to E
        A->>L: confirm: A sealed for B, knows e,<br/>and B answered E
        Note over L: match id H(5, s) recorded.<br/>Only A and B can tell who it is between.
        Note over A,B: Then: one sealed note each, messages off chain,<br/>and an optional stamp of a file
    end
```

<details>
<summary>The same flow, with the hashes</summary>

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

</details>

1. **Seal.** The sender proves in zero knowledge that they are in the member tree, without saying which leaf, and that the target is too. They spend one of eight slot nullifiers and a per-pair nullifier, and post a stealth envelope that only the target can find.
2. **Silence.** The target's client finds envelopes addressed to them with `H(1, skB·E)`. That gives a count and nothing more. If they never seal back, nothing else happens.
3. **Match.** When the second person seals, they answer every envelope addressed to them with `H(2, X, sk·X, s)`, keyed to the pair they are sealing for. The answer names the envelope `X` it answers. That is what stops the v1 forgery ([THREAT-MODEL.md](THREAT-MODEL.md#e1-a-member-could-forge-a-one-sided-match-critical-v1)). The member who shares `s` sees the answer and runs `confirm`. That circuit proves the caller sealed for the target, knows the envelope's one-time key, and that the target answered it. Then it records `H(5, s)`. The match lands no matter who sealed first. If the seals cross, `respond` catches the late one.
4. **Note.** After a match, each side can leave one note (text plus a way to reach them). It is encrypted for the pair and stored at an index only the pair can compute.
5. **Attachment.** A note can carry one PDF or Word file of up to 2 MB, such as a résumé. It stays on your device until you send the note after a match. Then it is sealed for the pair, padded to 128 KiB steps and parked with a file host, and the note holds its hash, so nobody can swap it ([THREAT-MODEL.md](THREAT-MODEL.md#attachments)).
6. **Conversation.** After the notes, the pair can keep writing, as much as they like. Messages are off chain: each one is sealed with AES-256-GCM under a key derived from `s`, padded to 256-byte steps, and published to five public Nostr relays as an event signed with a key both members share. Sending costs no DUST and needs no Lace approval. Only mutual pairs read a thread, so a message to someone who isn't a match is never read ([THREAT-MODEL.md](THREAT-MODEL.md#conversations)).
7. **Stamp (optional).** A conversation is deniable on purpose. When one side wants the opposite, such as an offer letter or a signed agreement, they can stamp a file on chain. `stamp` writes a fixed marker at `H(8, s, author, SHA-256(file))`, only for a recorded match and only under the caller's own key. The other member hashes the file on their device and finds the stamp; nobody else can tell who stamped or which file. The circuit was added to the live room after deployment with one maintenance transaction, with the same address, members and matches ([THREAT-MODEL.md](THREAT-MODEL.md#stamps), [EVIDENCE.md](EVIDENCE.md#stamps-a-seventh-circuit-on-the-live-v2-room)).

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
- **The shape of a conversation, from the relays.** A relay can't read a message or tell who is in the pair. Anyone can read, from the public relays, one key per pair, when each message was sent and its size in 256-byte steps. A relay also sees each client's IP address, the threads it reads, and which connection published each message, so it can tell which of the two members' connections wrote it. It can withhold messages, and it keeps them only as long as it chooses. Either member holds the pair's relay key, so either can replace or delete messages in the thread; the app shows a message it saw before as missing. Messages have no forward secrecy: a leaked member key opens every message still on the relays ([Conversations](THREAT-MODEL.md#conversations)).
- **That someone in a match stamped a file.** A stamp shows its match id, as a note does, so anyone can count a match's stamps and see when each was made. Not who stamped, and not which file. Stamps rest on the deployer's maintenance key, which can add or remove circuits ([Stamps](THREAT-MODEL.md#stamps)).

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
| **`transientHash` + `upgradeFromTransient`** | Hashes over field coordinates with domain tags 1–8. The proving backend can't hash a `JubjubPoint` directly. |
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
| `stamp` | 2.1 MB | 0.8 s | 129 s end to end, mostly the wallet balancing the fee | 0.26 DUST |

Measured by `npm run room:preview` and `npm run stamp` on 2026-11-27 (codespace proof server); every row's transaction is in [EVIDENCE.md](EVIDENCE.md#v2-on-preview). v1's answer and confirm proofs used 12.3 MB keys; v2's are 4.2 MB, about 3× faster to prove. The prover keys for the six circuits deployed with v2 add up to about 62 MB.

## Proof on Preview

[EVIDENCE.md](EVIDENCE.md) has the full tables, fees and the commands to check them. In short, on **v2**, the room `7e1651b9…393a`:
- **Deployed and seeded.** Deployed at block 287,005, then 43 real transactions, ending with two matches and four encrypted notes (blocks 287,164–287,180).
- **A human match, with sealed files both ways.** A person joined and sealed from a browser through Lace. @acme, a cast member, sealed back from our script. The browser recorded the match, and both sides left a note carrying a sealed file: `admit` 290,758 → `signal` 291,528 → `signal` 292,010 → `respond` 292,014 → `confirm` 292,040 → `leaveNote` 292,051 and 292,098. The other side opened the résumé and checked it against the ref in the note.
- **A seventh circuit, added in place.** One maintenance transaction added `stamp` (block 293,463). The address, members, matches and notes stayed, and the six existing verifier keys are unchanged. @acme stamped its file at block 293,509.

On **v1** (superseded): a human-in-the-loop match in the open room (blocks 282,684–282,844), and a scripted real-proof match on the first contract (`npm run e2e:preview`, blocks 277,509–277,517), where all 11 checks passed, including a forged `confirm` refused.

## Tests

299 tests in [`src/test/`](src/test). They run the compiled contract with `compact-runtime`, with no proof server, node or indexer. The conversation tests use a scripted relay, so they need no network either.

| File | Covers |
|---|---|
| `cleave.sim.test.ts` | The protocol end to end: admin gating, one-sided silence, matches for the pair only, crossing seals, the v1 forgery refused, rate limits, unlinkability, profiles, notes |
| `attacks.sim.test.ts` | One test per assert: who may seal, seal limits, forged answers, forged confirms, notes outside a match, profile writes |
| `v2-fixes.sim.test.ts` | Regression tests for the five holes our review found before deploying v2 |
| `property.sim.test.ts` | Random rooms: matches are exactly the mutual pairs, including when every one-sided sealer tries to forge |
| `privacy.sim.test.ts` | No secret anywhere in public state; padding answers look real; the [L1](THREAT-MODEL.md#l1-a-second-key-or-a-helper-can-test-a-seal) limit shown as real |
| `sdk.test.ts`, `codec.test.ts` | SDK helpers; profile and note encoding, including 500 random byte strings that must decode without throwing |
| `file.test.ts` | Sealed attachments: type and macro checks, padding, the ref check, and the file host's limits |
| `chat.test.ts` | Conversations: both members derive the same keys and nobody else can; every forged, altered or malformed event is refused; padding; gap counting; a planted message number can't block sending; the NIP-01 and BIP-340 format; the relay transport's dedupe, paging, reconnects and backoff, liveness probe, and cutting off a relay that floods forged events |
| `chatbook.test.ts` | The app's conversation book (`ui/src/app/engine/chatbook.ts`) on the in-memory relay: a late message counts as unread, one subscription per pair, a message removed from the relays counts as missing after a reload, pausing the relays |
| `stamp.sim.test.ts` | Stamps: only for a recorded match, only under the caller's own key, once per file and author; every byte of the digest matters; a stamp never disturbs notes, counters or other pairs; the transaction's public transcript holds exactly the match id, the stamp index and the fixed marker |
| `stamp-engine.sim.test.ts` | The app's stamp flow on the Sandbox engine, through the real circuit: who stamped a file, from either seat; a one-byte-different file is not stamped; refusals; the feed labels a stamp as a stamp and never as a note |
| `cheat.sim.test.ts` | The in-app Try to cheat page: each attack runs through the same code the page uses and must end with the exact refusal (or, for the known limit L1, the exact result), with the ledger unchanged; each cited assert must sit at its linked line in the contract |
| `recovery.sim.test.ts` | A seal whose one-time key was lost (tab closed mid-transaction, two tabs, an old backup) can still match: the key is rebuilt from the member key, and older seals recover through `respond` |
| `explain.test.ts` | Every wallet, indexer, circuit-file and contract error becomes one plain sentence; after a transaction is submitted it never says nothing was sent |
| `guards.test.ts`, `indexer.test.ts` | One sync at a time and in-order reads; indexer error handling, including dating a stamp |

```
npm run compile        # or compile:fast (no ZK keys) for the simulator only
npm test               # 299 passing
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
npm run room:act -- --as acme --chat <handle> --text 'Hi again'   # after a match: read the conversation, then send a message
npm run stamp -- --as acme --for <handle> --file brief.pdf [--verify]   # after a match: stamp a file on chain, or check who stamped it
npm run stamp:upgrade -- --dry-run      # the checks behind adding 'stamp' to a deployed room (maintenance key)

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
src/chat.ts, relay.ts       conversations: messages sealed for the pair, carried by public Nostr relays
src/stamp.ts                stamps: a file's SHA-256 recorded on chain for the pair, checkable only by the pair
src/room-public.ts          the open room's name, label, demo cast and seed story
src/session.ts, wallet.ts   Preview providers (proof server with 429 retry, level private state)
scripts/                    deployer wallet, funding, deploy, real-proof e2e, open room
src/test/                   simulator harness and tests
deployments/preview.json         v1 first contract: deployment and real-proof e2e record (no secrets)
deployments/preview-room-v1.json v1 open room: deployment, cast, seeds and acts (no secrets)
ui/src/app/                 the app: room directory and search, profiles and share links, seal, Messages, stamps
ui/src/app/engine/          Sandbox engine (compact-runtime) and Live engine (Lace DApp connector, Midnight.js 5)
ui/                         landing page, app, docs and deck (Vite + React + Motion)
ui/api/file.ts              the file host at /api/file: stores sealed files by hash (private Vercel Blob, 90 days)
THREAT-MODEL.md, EVIDENCE.md, BUSINESS.md
```

## The interface

The UI is set in Funnel Display, Funnel Sans and Geist Mono, with Day and Night themes and one accent colour, vermilion.
- **The hero:** the wordmark is cut along its middle. The halves lock together as you scroll, and a vermilion seam runs along the cut.
- **"Show chain":** re-renders any screen as the ledger sees it. A legend says what the view is, and sealed values are hatched, like a redaction.
- **Room page:** search by handle, headline, about line or what someone is open to (press `/`), narrow with the Open to chips, or show only the people you sealed for. Search runs on your device and sends nothing. **What is a room?** opens a short sheet that explains it.
- **Profile links:** `cleave-midnight.vercel.app/u/<handle>` opens a member's live profile, and a visitor without a seat can join from there. Your seat › Share my profile has the link and a QR code to show at an event. A link shared with only one person makes their seal easy to guess, and the app says so.
- **Hold to seal:** sealing is press-and-hold, because it can't be undone.
- **Ledger feed:** shows exactly what the chain recorded, one transaction at a time, with its circuit and block. That is honest, but it also makes timing easy to read in a quiet room ([L4](THREAT-MODEL.md#l4-small-rooms-and-timing)).
- **Messages:** every match is a conversation. The two notes from the chain open it, and the messages follow. Your latest message shows how many relays took it, and a gap in the other side's messages is shown, not hidden.
- **Stamp on chain:** any file in a conversation or a note can be stamped with one press-and-hold and one Lace approval. When either of you opens a stamped file, the app hashes it and shows who stamped it, and in which block.

## Limits and next steps

The full list, with the reason for each, is in [THREAT-MODEL.md](THREAT-MODEL.md#deliberately-not-defended-and-limits). The main ones:
- **One-sided interest is hidden from a target acting alone, not from a coalition.** Closed rooms with one verified key per person narrow this. Closing it fully needs a different primitive, such as MPC, threshold encryption or a trusted enclave.
- **The open room admits anyone.** It is a demo. Real rooms keep the admin secret private.
- **Transactions link to each other, and timing in a small room can name a sender.** Next steps: batching, random delays, cover traffic, and proving the pair nullifier by Merkle membership instead of disclosing it.
- **Admission trusts the room operator.** Next step: credential-based self-admission, such as proof of an email domain or a signed attestation.
- **Keys sit in plain text in browser storage, and a lost key can't be recovered.** Next step: passphrase-wrapped storage. Each seal's one-time key is now derived from the key, so the key alone rebuilds a seal the browser lost track of ([One-time keys](THREAT-MODEL.md#one-time-keys)).
- **Conversations have no forward secrecy, and they last only as long as public relays keep them.** A leaked member key opens every message still on the relays. Next step: a ratchet, so a leaked key doesn't open past messages.
- **Stamps are permanent only as long as the deployer's maintenance key isn't used against them.** That key added `stamp` to the live room, and it could add a circuit that erases entries. Next step: hand the authority to a multi-key committee, or to no one, once the contract is final.
- **`transientHash` values aren't guaranteed stable across network upgrades.** The fix is moving to `persistentHash` over field encodings.
- **A match takes three transactions**, about 75 s on Preview. The client syncs in the background.
- **Members need Lace and a local proof server today.** Next steps: operator-sponsored fees and in-browser proving.

## Licence

Apache-2.0 ([LICENSE](LICENSE)). Built on [Midnight](https://midnight.network) for the Midnight Buildathon on AKINDO.
