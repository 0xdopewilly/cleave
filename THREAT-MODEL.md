# Cleave threat model

This covers contract v2 ([`contract/cleave.compact`](contract/cleave.compact), `version = 2`) and the client in [`src/cleave.ts`](src/cleave.ts). Files attached to notes, and the host that stores them, are covered under [Attachments](#attachments).

> **Status.** v2 is live on Preview: the open room `7e1651b9…393a` ([EVIDENCE.md](EVIDENCE.md#v2-on-preview)). The older rooms (`84310b58…472a` and `55560cdc…8a90`) run **v1**, which has the bugs listed in [What we found](#what-we-found-in-our-own-v1-and-fixed-in-v2). Do not use the v1 rooms for anything real.

## The promise in one sentence

If you seal for someone and they never seal for you, the chain shows only that some member sealed for someone. They see a count, not your name, as long as they act alone. A match is recorded only when both of you sealed.

The rest of this page says exactly where that holds, and where it stops.

Notation: `skX` is member X's secret scalar, `pkX = skX·G`, and `s = skA·pkB = skB·pkA` is the point only A and B can compute. `H(n, …)` is the contract's hash with domain tag `n`. `O` is the identity point.

---

## Assets

| # | Asset | Why it matters |
|---|---|---|
| 1 | **One-sided interest**: who sealed for whom, when it was never returned | The whole product. Leaking it is the failure we exist to prevent. |
| 2 | **Mutual interest**: who matched with whom | Should be known to the pair only. |
| 3 | **Match soundness**: a match means both people sealed | A forged match exposes the victim and gives the forger their note and contact. |
| 4 | **Member secret key** `sk`, and each seal's one-time key `e` | With `sk`, anyone can act as you and list everyone you sealed for. |
| 5 | **Note contents** (text, contact and any attached file) | Written for one person. A file such as a resume can name you outright. |
| 6 | **Directory and profiles** | A handle and profile should belong to the key it lists. |
| 7 | **Room availability** | People should be able to join, seal and confirm. |

---

## Actors

Each actor below lists what they can and cannot do, and why, pointing at the circuit and the assert that enforces it. Assert messages are quoted exactly as they appear in the contract.

### 1. The curious target

B has received one or more seals and wants to know who sent them.

**Can:**
- Count the envelopes addressed to B. B's client checks `H(1, skB·E)` against every inbox tag (`myInbox`).
- See roughly when each one arrived, from the block of the `signal` transaction.

**Cannot, acting alone:**
- **Tell which member sent an envelope.** `signal()` posts `E = e·G` under the tag `H(1, e·pkB)`. Both values depend only on a fresh `e`, not on the sender's key. The slot nullifier `H(3, sk, i)` and the pair nullifier `H(4, sk, t)` need the sender's `sk`. The answers in the same transaction, `H(2, X, sk·X, s)`, need the sender's `sk` or the `e` of the envelope being answered.
- **Simulate a seal offline to test for a match.** B can compute `s` with every member. But no value that A posts alone is a function of `s` that B could check. The match id `H(5, s)` is posted only by `confirm()`, which needs B's own answer. That answer is posted only when B seals. The pair nullifier is keyed by the sender's `sk`, not by `s`. (An early draft used `H(4, s, me)`, which leaked this way. It was fixed before v1 was deployed.)
- **Accept for free.** B cannot answer or confirm without sealing. Both `respond()` and `confirm()` call `requireSealed`, which needs the caller's own pair nullifier (`"You haven't sealed for them"`).
  Tests: `the target cannot answer without sealing back, so it cannot accept for free`, and `the target cannot confirm the sender's seal, even knowing its ephemeral` (in `src/test/attacks.sim.test.ts`).

**Can, with help:** with a second key, or with anyone who sealed for the same person, B can test whether a given member sealed for B. See [L1](#l1-a-second-key-or-a-helper-can-test-a-seal). With a modified client B can also seal back, learn first, and hold back. See [L2](#l2-the-first-to-learn-can-hold-back).

### 2. A bystander or the indexer

This is anyone reading the chain, including the indexer that serves our app.

**Can see:**
- Every transaction: its circuit name (`entryPoint`), block, fee, and every disclosed value.
- What each circuit discloses:

  | Circuit | Discloses |
  |---|---|
  | `admit` | handle, public key, profile |
  | `setProfile` | profile, under the key `H(7, pk)`. That key names the member, so this transaction is tied to a handle. |
  | `signal` | two member-tree roots (sender and target), slot nullifier, pair nullifier, inbox tag, envelope `E`, 4 answers |
  | `respond` | the caller's pair nullifier, 4 answers |
  | `confirm` | the caller's pair nullifier, the inbox tag of the caller's envelope, the other side's answer tag, the match id |
  | `leaveNote` | the match id, the note index `H(6, s, author)`, and 256 bytes of ciphertext |

- The public counters: `memberCount`, `signalCount` and `matchCount`.
- **Links between transactions.** A `respond` shares its pair nullifier with the `signal` it serves. A `confirm` shares values with the two seals that made the match. So an outsider can tell that seal X and seal Y are the two halves of one match, and which one belongs to the confirmer. Our live client sends a burst of `respond` transactions right after a seal, which also groups one member's seals together. See [L3](#l3-transactions-link-to-each-other).

**Cannot:**
- Compute who sealed for whom. Every tag, nullifier, answer and match id needs `sk`, `e` or `s`.
- Read a note. Notes are AES-256-GCM under `HKDF-SHA256(s, salt "cleave:note:v2", info = author key)`. They are always 256 bytes, so neither the length of the text nor whether a file is attached shows.
- Learn what a client is interested in from its queries. The client downloads the whole contract state and scans it locally. The indexer still sees the client's IP address and when it reads.

### 3. A malicious member

This is a member with one admitted key and a modified client, who can feed any witness into any circuit.

**Cannot:**
- **Forge a match.** `confirm()` needs `H(2, E, e·pkB, s)` in `responses`, with `E = e·G` computed in the circuit. Answers enter `responses` only through `postResponses`, as `H(2, x, sk'·x, s')`. For that to equal the required value:
  - `x = E = e·G`;
  - `sk'·e·G = e·skB·G`, so `sk' = skB`. This holds because `e ≠ 0` (`"Bad ephemeral"`), and because the circuit refuses any point outside the prime-order subgroup;
  - `s' = skB·t' = s`, so `t' = pkA`.

  `postResponses` runs in channel `pkA` only inside `signal()` or `respond()` with target A, and both run behind B's own pair nullifier for A. **So a match implies both members sealed, unless a secret key is stolen.**
  Tests: `v2 refuses the v1 forged match: a member cannot post the answer only the target can post` and `v2 refuses the forged answer through respond() too, and respond() from anyone who did not seal` (`src/test/cleave.sim.test.ts`). The `forged answers` block in `src/test/attacks.sim.test.ts`. The property test `random rooms: matches are exactly the mutual pairs` (`src/test/property.sim.test.ts`).
- **Seal more than 8 times, or twice for one person.** There are 8 slot nullifiers `H(3, sk, i)` with `i < 8` (`"No seals left"`, `"Seal slot already used"`), and one pair nullifier per target (`"You already sealed for them"`).
- **Seal for yourself** (`"You can't seal for yourself"`) **or for a non-member** (`requireMember(t)`: `"Path is not for this key"`, `"Not a member"`).
- **Use an envelope twice** (`"Reused ephemeral"`) **or the zero one-time key** (`"Bad ephemeral"`, in both `signal` and `confirm`).
- **Write someone else's profile.** `setProfile()` derives the key from the caller's own `secretKey()`.
- **Write someone else's note, or overwrite one.** The note index is `H(6, s, publicKey(sk))`, so the author slot is always the caller's own key. `"Note already left"` makes a note write-once. A note also needs a recorded match (`"Not a match"`).
- **Respond or confirm on a seal they did not make** (`"You haven't sealed for them"`).

**Can:**
- Hold back an answer to learn first ([L2](#l2-the-first-to-learn-can-hold-back)).
- Act as a helper for someone else's test ([L1](#l1-a-second-key-or-a-helper-can-test-a-seal)).
- Flood a target with seals, up to 8 per key ([Griefer](#6-a-griefer)).
- Call `respond()` as often as they like once they have sealed. Each call adds 4 rows. Only fees limit it.

### 4. The operator (room admin)

This is whoever holds the room's admin secret.

**Can:**
- Admit any key under any free handle with any profile (`requireAdmin`: `"Only the admin can do this"`).
- **Mint extra keys.** An operator can admit keys they hold. Working with any one member, the operator can then test which members sealed for that member ([L1](#l1-a-second-key-or-a-helper-can-test-a-seal)). An earlier version of our docs said the operator "sees the directory and nothing else". That was wrong.
- Refuse to admit someone.

**Cannot:**
- See seals, answers or matches. These need member keys.
- Read notes, or the files attached to them, even when they also run the file host.
- Overwrite an admitted member's profile. In v2, `admit` refuses a key already in the room (`"Key already in the room"`). v1 allowed it.
- Remove a member. No circuit removes one, so an operator also cannot ban an abuser ([L6](#l6-operator-trust-and-no-removal)).

**The open demo room:** its admin secret is `SHA-256("cleave:open-room:v2")`. It is public on purpose ([`src/room-public.ts`](src/room-public.ts)), so in that room **everyone is the operator**. The v1 open room used `"mutual:open-room:v1"`.

**The demo cast:** one operator holds every cast member's key (in `.env.preview`, which is not in the repo). The cast's seed story is published in `ROOM_SEEDS` on purpose, so you can check the app against it. The cast is fictional.

### 5. A Sybil in the open room

This is anyone who mints many keys with the public admin secret.

**Can:**
- Admit as many keys as they like, until the 1,024 limit. Each key gets its own 8 seals, so the seal limit means nothing here.
- Inflate anyone's admirer count.
- Squat handles, including look-alikes. The contract compares handles as raw bytes, while our join form allows only `a–z 0–9 . _ -`.
- Run the helper test for free, so **in the open room, anyone can learn who sealed for them** ([L1](#l1-a-second-key-or-a-helper-can-test-a-seal)).

**Cannot:**
- Forge a match.
- Re-admit an existing key (`"Key already in the room"`).
- Admit the identity point (`"Not a valid key"`).
- Write a profile for a key that was never admitted (`"Join the room first"`).

### 6. A griefer

This is anyone trying to slow the room down or break it.

| Attack | Effect | Status |
|---|---|---|
| Fill the room | 1,024 admits close the open room for good. There is no removal. | **Open-room only. Not defended.** The fix is a redeploy. Real rooms keep the admin secret private. |
| Flood a member's inbox | N seals for a victim make the victim's client owe about `ceil(N/4)` `respond` transactions for each person the victim sealed for. On Live, each one needs a Lace approval. A real seal can sit behind the flood. | **Not defended.** Fees and the 8 seals per key bound it in a closed room. |
| `respond` spam | One seal buys unlimited `respond` calls, 4 rows each. | **Not defended.** Fees bound it. A per-pair counter would link calls, so we chose not to add one. |
| Joins that cancel each other | In v1, `admit` pinned the exact `memberCount` in its proof, so two joins built on the same state made the second one fail. | **Fixed in v2**: `memberCount.lessThan(1024)` pins only the true/false result. Test: `the member cap check does not pin the exact count (two joins built on the same state both land)` (`src/test/v2-fixes.sim.test.ts`). |
| Proofs that go stale when someone joins | In v1, a proof against the current member root failed if anyone joined before it landed. | **Fixed in v2**: `HistoricMerkleTree<10>` accepts past roots. Test: `a seal proved against an older member list still lands after someone else joins`. |
| Both sides confirm at once | The second `confirm` fails with `"Already matched"` after its proof is made. | **Not defended.** It costs a wasted proof, and possibly a fee. |

### 7. A device thief, or a compromised browser

This includes a malicious extension, script injection on our site, a bad dependency in the bundle, or a shared computer.

**Can:**
- Read local storage. It holds the secret key in hex, the target and one-time key of every seal you made, and your note drafts, all in plain text. The **Back up key** file holds the same data. A file attached to a draft is on the device unencrypted too.
- So they can see every seal you made, including one-sided ones. They can act as you and read your notes.
- Even `sk` alone is enough to rebuild your seal list: check `H(4, sk, pkX)` against `spent` for every member X.

**Cannot be stopped after the fact.** The contract has no key rotation and no revocation. See [L7](#l7-keys-lost-or-stolen).

### 8. Your proof server

Lace proves each transaction through the proof server it is set to use. That server receives every private input: `sk`, the target, `e` and the incoming points. **If Lace uses a remote proof server, its operator learns whom you sealed for.** Our docs tell you to run one on `localhost:6300`. The app cannot check which server Lace actually uses.

---

## What we found in our own v1 and fixed in v2

### E1. A member could forge a one-sided match (critical, v1)

**The bug.** In v1 an answer was `H(2, sk·X, s)`, with no `X` inside the hash. `confirm()` checked for `H(2, e·pkB, s)`. The incoming points `X` are private inputs, so the sender chooses them.

**The attack.** A seals for B with one-time key `e`. In the same transaction, A slips in one incoming point:

```
X = (e · skA⁻¹) · pkB
skA · X = e · pkB
```

So A's own `postResponses` posts `H(2, e·pkB, s)`. That is exactly the answer only B was supposed to be able to post. A then runs `confirm()`, and the match `H(5, s)` is recorded although B never sealed. In v1, B's app then said "It's mutual".

**The fix (v2).** The answer now names the envelope it answers: `H(2, X, sk·X, s)`, and `confirm()` checks it with `X = E = e·G`, computed in the circuit. A forger now needs both `x = e·G` and `skA·x = e·pkB`. That gives `skA·e·G = e·skB·G`, so `skA = skB`. The full argument is under [actor 3](#3-a-malicious-member).

Also in v2:
- `respond()` and `confirm()` require the caller's pair nullifier. In v1, `respond()` had no membership check at all.
- The client shows "mutual" only when you sealed **and** the match is recorded (`isMutual`), as a second line of defence.

**Proof it is closed.** These tests replay the v1 attack against v2:
- `v2 refuses the v1 forged match: a member cannot post the answer only the target can post` (`src/test/cleave.sim.test.ts`)
- `v2 refuses the forged answer through respond() too, and respond() from anyone who did not seal` (same file)
- `no incoming point the sender can pick in signal() fakes the target answer` and `… in respond() …` (`src/test/attacks.sim.test.ts`)
- `treats a match id without our own seal as not mutual (defence against a forged v1 match)` (`src/test/sdk.test.ts`)

### Found by our own review of v2, before deploying it

Three separate reviews attacked the v2 contract in the simulator before deploy. They found five more holes. All are fixed in the contract source, and each has a regression test in [`src/test/v2-fixes.sim.test.ts`](src/test/v2-fixes.sim.test.ts).

| # | Hole | How it worked | Fix (assert) | Regression test |
|---|---|---|---|---|
| E5 | **Zero one-time key** (critical) | `e = 0` makes the envelope `E = O`, so its tag `H(1, O)` matches **every** member's scan. `confirm()` accepted `e = 0`, and A can post `H(2, O, O, s)` itself (`skA·O = O`), so the forged match came back. Worse, honest clients answer that envelope in every channel, so any target could compute `H(2, O, O, skT·pkX)` for each member X and list who sealed for them. Our review reports that the compiled circuit's IR check passed for the forged `confirm`, and proof server 9.0.2 produced a proof for it. | `"Bad ephemeral"` in `signal()` **and** `confirm()`. The client also skips any envelope at `O` (`myInbox`). | `a one-time key of 0 is refused when sealing and when confirming` |
| E6 | **Identity point as a member key** (high) | `admit` accepted `pk = O`. Its secret key is 0, which everyone knows. A seal for it posts `H(1, O)` with any `e`, so checking `e` in `signal()` alone would not have been enough. A match on that pair let any key write unlimited notes. | `"Not a valid key"` (`jubjubPointX(pk) ≠ 0`) in `admit` | `the identity point cannot join as a member key` |
| E7 | **Re-admitting a key under a new handle** (high) | `admit` checked the handle but not the key, and overwrote that key's profile. In the open room anyone could replace a member's profile with a phishing link. They could also add a decoy handle: a seal for the decoy was really a seal for the victim. | `"Key already in the room"` | `a key joins once: re-admitting it under a new handle (to overwrite its profile) is refused` |
| E8 | **Profiles for keys outside the room** (low) | `setProfile` accepted any key, which let anyone grow the room's state without limit. | `"Join the room first"` | `only admitted keys can write a profile; members can still edit theirs` |
| E9 | **Joins that cancel each other** (medium) | See [Griefer](#6-a-griefer). | `memberCount.lessThan(1024)` | `the member cap check does not pin the exact count (two joins built on the same state both land)` |

The reviews also tried these attacks, and each one failed:
- Small-order and off-curve keys: the compiled circuit refuses them when it decodes the point.
- A secret key with the group order added (`sk + r`): the compiled circuit refuses it as not canonical.
- Overwriting someone else's note or profile.
- Taking a used handle.
- More than 8 seals per key, or a second seal for the same person.
- Responding or confirming without having sealed.

**The v1 rooms on Preview still have E1, E5 and E6.** v1's `admit` also accepts a key that is already in the room, under a second handle. v1 has no profiles, so that only gives decoy handles. We are not patching v1. v2 is a fresh deployment, so nobody has to migrate.

---

## Deliberately not defended, and limits

### L1. A second key or a helper can test a seal

**What happens.** An honest client answers every envelope in its inbox, in every channel it has sealed in. So if candidate B sealed for T, B's client posts `H(2, X, skB·X, s_BT)` for each envelope X in B's inbox.

Now take a helper Z who seals for B with one-time key `e_Z`, then gives `e_Z` to T. T can compute:

```
skB · X = e_Z · pkB      (from e_Z and B's public key)
s_BT    = skT · pkB      (from T's own key)
```

T then checks whether `H(2, e_Z·G, e_Z·pkB, skT·pkB)` is in `responses`. It is there exactly when B sealed for T. T never seals, and B sees only "someone sealed for me".

**Who can do it:**
- In the open room, anyone, by minting a second key.
- In a closed room, two members working together, one person holding two keys, or the operator working with one member.
- One helper seal can test one candidate for every member who receives `e_Z`. If `e_Z` is published, every member can test that candidate.

**What it cannot do:** forge a match. `confirm()` still needs B's answer to T's own envelope.

**Why there is no simple fix.** B's answer is built from `skB`, X and `s_BT`. Anything the honest author of X can check, the author working with T can check too. A fix needs a different primitive, such as a matcher run under MPC or threshold encryption, or a trusted execution environment. That is out of scope for this wave.

**What we do instead.**
- We state the guarantee as **"against a target acting alone"**.
- Real rooms should admit one verified key per person. That stops one person holding two keys, but not two real people working together.

The test `a target working with another admirer of the same person can tell that person sealed for them` (`src/test/privacy.sim.test.ts`, under `known limits`) shows this limit is real. It passes when the leak is present, so the docs cannot quietly claim more than the contract gives.

### L2. The first to learn can hold back

A seals for B. B seals back with a modified client that fills its incoming points with random points instead of answering A's envelope. A's honest client then answers B's envelope.
- B can now confirm, so B knows A is interested.
- A cannot confirm, and sees nothing to do.
- B can record the match later, or never.

"Both or neither" fails against a modified client. Each key's 8 seals bound how many people it can test this way. Fair exchange needs a trusted or threshold matchmaker, or a protocol that releases the answer bit by bit. Neither is built.

### L3. Transactions link to each other

`respond()` and `confirm()` disclose the caller's pair nullifier. `confirm()` also discloses the caller's inbox tag and the other side's answer tag. From public data alone, an outsider can:
- tell which two seal transactions became one match;
- tie each `respond` to the seal it serves;
- see how many unmatched seals a member has, from the burst of `respond` transactions that follows each sync.

This links transactions to each other, not to names. A name comes in when timing or the wallet ties one of them to a member ([L4](#l4-small-rooms-and-timing), [L9](#l9-fees-and-the-wallet)).

A fix would prove "I sealed for t" as membership in a Merkle tree of commitments, the way `requireMember` already works, instead of disclosing the nullifier. That is future work.

### L4. Small rooms and timing

"Someone sealed for you" hides the sender only among the other members, and timing narrows that fast.
- `admit` and `setProfile` are tied to a handle.
- Every transaction's circuit and block are public.
- **The app's Ledger feed lists each transaction with its circuit, block and public bytes.** An older README said the interface showed only aggregate counters. That was wrong.

**Our own match is an example.** On the v1 open room, the human-in-the-loop match in [EVIDENCE.md](EVIDENCE.md) went like this:
- A review pass that scanned the blocks found no room activity for about 5,000 blocks before it.
- Then came `admit` at 282,684, `signal` at 282,701, `signal` at 282,739, two `respond`s, and `confirm` at 282,844.
- Anyone watching could guess that the new member matched someone.

The fixes are a random delay between joining and sealing, batching, and cover traffic from a room bot. None of these is built.

### L5. The open room admits anyone

The open room has no Sybil resistance, so [actor 5](#5-a-sybil-in-the-open-room) applies in full. Treat it as a demo. Use it to watch the protocol work, not to say anything you need to keep private.

### L6. Operator trust and no removal

In a closed room the operator decides who is in. They can admit extra keys ([L1](#l1-a-second-key-or-a-helper-can-test-a-seal)), and they cannot remove anyone. The member tree keeps every past root, so even an added "revoked" list would need its own check. Membership is permanent, and the 8 seals per key never reset.

### L7. Keys lost or stolen

- **Lost key.** You cannot scan your inbox, confirm or read your notes. Your handle and seat cannot be reused. Nobody can recover them.
- **Old backup.** A backup made before a seal lacks that seal's one-time key. You can still answer the other side, because `respond` needs only `sk`. But you cannot confirm on your own envelope. The SDK does not rebuild the seal list from `sk` yet.
- **Stolen key.** It reveals your whole seal list and lets the thief act as you. It cannot be revoked.

### L8. Profiles and notes are public-chain data

- **Profiles** are plain text on a public chain: headline, about, link and "open to". Anyone can read them, forever. A member can change theirs at any time, and nobody reviews it.
- **Notes** are encrypted, but they stay on the chain forever. Anyone can see that a note exists and when it was posted, because it sits next to its match id. If either member's `sk` ever leaks, both notes can be read, and so can any attached file the host still holds. A note is write-once, so it cannot be corrected, and neither can its file.

### L9. Fees and the wallet

**Known.** We checked the v1 `confirm` at block 282,844 on the Preview indexer:
- it has no unshielded inputs or outputs;
- its fee shows as a `DustSpendProcessed` event;
- the indexer API has no field for a payer address.

Every transaction a member makes is sent from the same Lace wallet.

**Assumed, not verified:**
- That DUST fee payments from one wallet cannot be linked to each other by someone reading raw transactions.
- That the node and RPC endpoint learn nothing beyond the sender's IP address and timing.

If fee payments do link, then every seal links to that member's public `admit`, and L3 and L4 become name-level leaks. We have not tested this. We list it as an open question for the Midnight team.

### L10. Counts are public

`memberCount`, `signalCount`, `matchCount` and the number of notes per match are public. Each member also learns how many envelopes they received, and roughly when.

### L11. Other limits

- **Seal limits are per key, not per person.**
- **`transientHash` may not be stable** across network upgrades. A ledger upgrade could make stored tags impossible to recompute. The fix is `persistentHash` over field encodings.
- **Client cost grows** with the number of people you sealed for times the size of the inbox. Every refresh rescans the inbox.
- **The JavaScript simulator is laxer than the circuit.** At `admit` it accepts small-order and off-curve keys that the real circuit refuses. A simulator test can reach states the chain cannot.

---

## Attachments

A note can carry one file: a PDF or a Word (`.docx`) file of up to 2 MB, such as a resume. A file is far too big for the chain, so it is sealed on the device and parked with a file host. The client code is in [`src/file.ts`](src/file.ts) and [`src/file-format.ts`](src/file-format.ts). The host is [`ui/api/file.ts`](ui/api/file.ts).

### How a file is sealed

```
key  = HKDF-SHA256(ikm = s, salt = "cleave:file:v2", info = author's public key)
blob = 12-byte IV ‖ AES-256-GCM(key, header ‖ file ‖ zeros up to a multiple of 128 KiB)
ref  = the first 16 bytes of SHA-256(blob)
```

- `s` is the pair secret the notes use, under its own salt, so a file key is never a note key. Through `info`, each side of the pair gets its own key.
- The header holds a format version, the kind, the cleaned file name and the exact size. All of it is inside the ciphertext.
- Padding to 128 KiB steps leaves a sealed file one of 17 sizes. A 300 KB resume and a 350 KB one look the same.
- The ref, the kind and the size in KiB go inside the author's note (note format v2), which is encrypted for the pair and stored on chain by `leaveNote`. So only the pair learns that a file exists. The ref is both the file's address on the host and the check that it is the right file.

### When it leaves the device

Before a match, an attached file stays on your device with your note draft. It is sealed and uploaded only when you send your note after a match, right before the `leaveNote` transaction. If the seal is never returned, the file is never uploaded. In the Sandbox the host is in memory (`MemoryFileHost`), so nothing leaves the browser at all.

### The file host

The host is `/api/file` on the site that serves the app, backed by a private Vercel Blob store. Whoever hosts the app runs it: for a real room, the room's operator; for cleave-midnight.vercel.app, us. It does two things:
- `POST` stores the raw bytes at `f/<ref>`, computing the ref itself, and returns it. The first upload of a ref is final (write-once). It refuses any body that is not the IV and tag around 1 to 17 whole 128 KiB steps.
- `GET ?ref=` returns the bytes, or 404.

**Sees:**
- Padded ciphertext and its ref.
- Its size step: which of the 17 sizes the file was padded to.
- When each upload and download happens, and the IP address it comes from.

**Cannot:**
- **Read the file.** It never sees a key, the pair secret, a file name or a member key.
- **Tie a file to a person, a pair or a match from the stored data.** The ref is a hash of ciphertext, and on chain it appears only inside an encrypted note. Request metadata is another matter: see Upload timing below.
- **Swap the file.** The reader takes the ref from the author's note, decrypted from the chain, and checks that the blob hashes to it before decrypting (`openFile`: "The stored file is not the one in the note."). Only the author's key can write the author's note: it lives at `H(6, s, publicKey(sk))` and is write-once. So neither the host nor the other side of the pair, who can derive the same file key, can point the note at another file.
- **Let another uploader overwrite a file.** The host computes the ref from the bytes it receives, so a path always holds bytes that hash to it.

Anyone can upload bytes of a valid size, so the host serves them only as a download (`content-disposition: attachment`, `x-content-type-options: nosniff`), never as a page on the site's origin.

### Limits

- **The host can withhold or delete a file.** The ref proves integrity, not availability. The note still opens and says a file was attached, but the file can't be fetched.
- **Upload timing and IP addresses.** The upload happens moments before the `leaveNote` transaction, and the match id is public. So whoever runs the host and also watches the chain can, in a quiet room, link the uploader's IP address to that match. When the other side later downloads the same ref, their IP address joins it: the operator learns that those two addresses are the two sides of one match, and when the file was read. It does not learn the handles unless an address names them ([L4](#l4-small-rooms-and-timing)). If that matters, send and open files over a VPN or Tor, or send a note without a file.
- **Files expire after 90 days.** The note stays on chain forever, but its file does not. After 90 days the note still says a file was attached, and the file is gone.
- **A file from your match is still a file from a stranger.** The type is checked from the bytes, never the name: a PDF must start with `%PDF-`, and a Word file must be a ZIP holding `word/document.xml`. Word files with macros (a `vbaProject` part, or a macro-enabled content type) are refused when you attach one, and again when your match's app opens it: after decrypting, the reader's client runs every check the sender's did, so a modified sending client can't skip them, and it gives the file a clean name with the right extension. These checks read the file's bytes, not its internals, so they are a filter, not a proof, and a valid PDF can still target a bug in the program that opens it. The app never renders a file itself: a PDF opens in the browser's own viewer. Treat it like any attachment from someone you haven't met.
- **Abuse of the host.** Anyone can upload bytes of a valid size. The brakes: uploads must come from the app's own pages (a raw-bytes content type that forces a CORS preflight the host never answers, and a `Sec-Fetch-Site` check), so other websites can't use their visitors' browsers; each address gets 12 uploads and 120 downloads per 10 minutes, with IPv6 counted per /64; each server instance takes at most 256 MB of uploads an hour; Vercel's CDN answers repeat downloads of a ref, which never changes; and every blob expires after 90 days. A spammer with many addresses can still fill storage up to those limits and run up the operator's bill, or use the host as a 90-day drop for padded bytes. **Not defended** beyond that.
- **Orphaned uploads.** If the `leaveNote` transaction fails after the upload, the sealed file stays on the host until it expires. No note points to it, and nobody can read it.
- **The ref is 128 bits.** Replacing a stored file with another under the same ref needs a second preimage, about 2^128 work. Only an author could gain from a collision (about 2^64 work), and only to swap their own file for another of their own after sending it.

---

## Where each piece of data lives

| Data | On your device only | On chain, public | On chain, readable only by the pair | Notes |
|---|---|---|---|---|
| Secret key `sk` | ✓ (local storage, backup file) | | | Plain text today |
| One-time key `e` for each seal | ✓ | | | Needed to confirm |
| Who you sealed for | ✓ | as `H(4, sk, target)`, which needs `sk` to read | | [L1](#l1-a-second-key-or-a-helper-can-test-a-seal), [L3](#l3-transactions-link-to-each-other) |
| Note draft, before a match | ✓ | | | Never sent unless the seal becomes mutual |
| File attached to a draft, before a match | ✓ | | | Never uploaded unless the seal becomes mutual and you send the note |
| Handle and public key | | ✓ (`directory`, `members`) | | Written by `admit` |
| Profile | | ✓ (`profiles[H(7, pk)]`) | | Plain text |
| Envelope `E` and inbox tag | | ✓ (`inbox`) | | Only the target can tell it is theirs |
| Slot and pair nullifiers | | ✓ (`spent`) | | Only the sender can compute them |
| Answers `H(2, X, sk·X, s)` | | ✓ (`responses`) | meaning: pair only | Except [L1](#l1-a-second-key-or-a-helper-can-test-a-seal) |
| Match id `H(5, s)` | | ✓ (`matches`) | who: pair only | Outsiders see that a match happened, and which seals ([L3](#l3-transactions-link-to-each-other)) |
| Note | | 256 bytes of ciphertext (`notes`) | ✓ | Fixed size, write-once |
| Attached file, after you send | | | its ref, kind and size, inside the note | The file itself is padded ciphertext on the file host for 90 days ([Attachments](#attachments)) |
| Your admirer count | computed on device | | | From public data plus your `sk` |
| Counters | | ✓ | | `memberCount`, `signalCount`, `matchCount` |
| Member-tree roots in each `signal` | | ✓ | | Shared by every proof made at that time |
| Every private input | **and** your proof server | | | [Actor 8](#8-your-proof-server) |
