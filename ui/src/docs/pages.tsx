import type { ReactNode } from 'react';
import { C, Callout, Card, Cards, Code, Facts, H2, H3, Hash, Kbd, L, Step, Steps, Table } from './ui';
import room from '../../../deployments/preview-room.json';
import { ROOM_CAST, ROOM_LABEL, ROOM_NAME, ROOM_SEEDS } from '../../../src/room-public';

// The docs, page by page. Every fact here comes from the repo: README.md,
// THREAT-MODEL.md, EVIDENCE.md, contract/cleave.compact, contract/witnesses.ts,
// src/cleave.ts, src/profile.ts, src/note.ts, src/file.ts, src/file-format.ts,
// src/chat.ts, src/relay.ts, src/stamp.ts, ui/api/file.ts, src/room-public.ts,
// the deployments/*.json records and the npm scripts.

export type DocPage = {
  slug: string;
  title: string;
  group: 'Getting started' | 'Protocol' | 'Reference' | 'Operate';
  summary: string;
  /** h2 titles, in order. Used by search; the contents rail reads the DOM. */
  sections: string[];
  /** Extra words for search. */
  keywords?: string;
  Body: () => ReactNode;
};

/** v1 contracts on Preview. Superseded by v2: they have the bugs THREAT-MODEL.md lists. */
const FIRST = '84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a';
const ROOM_V1 = '55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90';
/** The open room the app uses. Until the v2 redeploy writes deployments/preview-room.json, this is still the v1 room. */
const ROOM = room.contract.address as string;
const ROOM_IS_V1 = ROOM === ROOM_V1;
/** The maintenance update that added `stamp` to the open room in place, from its deployment record. */
const STAMP_UPGRADE = ((room as { acts?: { circuit: string; as: string; blockHeight: number }[] }).acts ?? []).find(
  (a) => a.circuit === 'stamp' && a.as === 'maintenance authority',
);
const REPO = 'https://github.com/0xdopewilly/cleave';
const THREATS = `${REPO}/blob/main/THREAT-MODEL.md`;
const EVIDENCE = `${REPO}/blob/main/EVIDENCE.md`;
/** Filled in by the maintainer from the final `npm test` run. */
const TEST_COUNT = '299';

const seedKey = (a: string, b: string) => `${a}>${b}`;
const SEEDS = new Set(ROOM_SEEDS.map(([a, b]) => seedKey(a, b)));
const SEED_MATCHES = ROOM_SEEDS.filter(([a, b]) => a < b && SEEDS.has(seedKey(b, a)));
const SEED_ONE_SIDED = ROOM_SEEDS.filter(([a, b]) => !SEEDS.has(seedKey(b, a)));

/* ------------------------------------------------------------------ */

const intro: DocPage = {
  slug: '',
  title: 'Introduction',
  group: 'Getting started',
  summary: 'Cleave is double-blind interest matching on Midnight. You seal half a signal for someone. If they never seal theirs, nobody learns you asked.',
  sections: ['The problem', 'What Cleave guarantees', 'Two ways to try it', 'Key facts', 'Where to go next'],
  keywords: 'overview hiring rooms guarantees limits sandbox live preview contract address v2 v1 licence threat model',
  Body: () => (
    <>
      <p>
        You seal half of a signal for someone. It goes on a public chain, but nobody can read it, including the person it is for. If they never seal
        theirs, nothing ever happens. If they do, the two halves fit, and only the two of you can tell who it was between.
      </p>

      <H2>The problem</H2>
      <p>
        In some rooms, asking first costs something. If you tell a company you are open to leaving, your current employer might hear about it. If you
        ask someone to co-found with you and they say no, things are awkward. So people often say nothing, and good matches never happen.
      </p>
      <p>
        The flagship use is <strong>hiring</strong>. You can tell three companies you are open, and your boss can’t find out you looked. The same protocol
        works for co-founders, acquisitions (“would you sell?”), investors, and old colleagues who might want to work together again.
      </p>

      <H2>What Cleave guarantees</H2>
      <ul>
        <li>
          <strong>A match needs both seals.</strong> Nobody can record a match with someone who never sealed for them. The contract checks this in{' '}
          <C>confirm</C>.
        </li>
        <li>
          <strong>The person you sealed for sees a count, not your name</strong>, as long as they act alone.
        </li>
        <li>
          <strong>Only the pair can tell who a match is between.</strong> Everyone else sees that a match happened.
        </li>
        <li>
          <strong>Seals are anonymous.</strong> A seal proves “some admitted member did this” without saying which.
        </li>
        <li>
          <strong>Seals are limited.</strong> Each key has 8, and can seal for the same person only once.
        </li>
      </ul>
      <Callout kind="warning" title="Where it stops">
        Someone working with a second key, or with anyone else who sealed for you, can test whether you sealed for them. In the open demo room anyone can
        make a second key. Timing can also give a sender away in a quiet room. See <L to="/docs/privacy#limits">Limits</L> and the{' '}
        <L to={THREATS}>threat model</L>.
      </Callout>

      <H2>Two ways to try it</H2>
      <Table
        head={['Mode', 'What runs', 'You need']}
        rows={[
          [
            <strong>Sandbox</strong>,
            'The compiled v2 contract, in your browser tab, through compact-runtime. Same circuits and asserts, no proofs and no chain.',
            'Nothing. Open the app.',
          ],
          [
            <strong>Live</strong>,
            ROOM_IS_V1
              ? 'The open room on Midnight Preview, with real proofs and real transactions. The v2 room is not deployed yet.'
              : 'The open room on Midnight Preview. Every move is a real zero-knowledge proof and a real transaction.',
            'Lace on Preview, tDUST, and a proof server on localhost:6300.',
          ],
        ]}
      />

      <H2>Key facts</H2>
      <Facts
        items={[
          ['Network', 'Midnight Preview'],
          ['Contract', <>v2, <C>contract/cleave.compact</C></>],
          ['Open room', ROOM_IS_V1 ? 'v2 deployment pending' : <Hash value={ROOM} />],
          ['v1 (superseded)', <><Hash value={FIRST} /> and <Hash value={ROOM_V1} /></>],
          ['Compact', 'Language 0.28, toolchain 0.36.1, ledger 9'],
          ['Proof server', 'midnightntwrk/proof-server:9.0.2'],
          ['Tests', `${TEST_COUNT} tests, run in CI on every push`],
          ['Licence', 'Apache-2.0'],
        ]}
      />

      <H2>Where to go next</H2>
      <Cards>
        <Card to="/docs/quickstart" title="Quickstart">
          Seal your first half in the Sandbox, then try it live with Lace.
        </Card>
        <Card to="/docs/how-it-works" title="How it works">
          Seal, silence, match, and why the textbook design leaks.
        </Card>
        <Card to="/docs/privacy" title="Privacy model">
          What each seat can see, and the limits.
        </Card>
        <Card to="/docs/contract" title="Contract reference">
          Ledger, witnesses, circuits, domain tags and errors.
        </Card>
        <Card to={THREATS} title="Threat model" external>
          Eight attackers, what each can and can’t do, and why.
        </Card>
        <Card to={EVIDENCE} title="Evidence" external>
          Transactions on Preview and the commands to check them.
        </Card>
      </Cards>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const quickstart: DocPage = {
  slug: 'quickstart',
  title: 'Quickstart',
  group: 'Getting started',
  summary: 'Seal a half in the Sandbox in under a minute, then do it for real on Midnight Preview with Lace.',
  sections: ['Sandbox', 'Live on Preview', 'Get a counterpart to seal back', 'Back up your key'],
  keywords: 'lace wallet faucet tnight tdust dust proof server docker localhost 6300 join handle profile seal hold record confirm note backup key restore sign out log out disconnect room:act messages conversation chat stamp file on chain',
  Body: () => (
    <>
      <H2>Sandbox</H2>
      <p>
        The Sandbox deploys the compiled contract inside your tab with <C>compact-runtime</C>. The circuits and asserts are the ones that run on
        Midnight. There are no proofs and no chain, and every seat’s device lives in the same tab, so you can play both sides.
      </p>
      <Steps>
        <Step title={<>Open <L to="/app">the app</L></>}>The room is ready in a few seconds. You start as one seat in a seeded room.</Step>
        <Step title="Pick someone from the directory">Open their profile, or press Seal next to their handle.</Step>
        <Step title="Hold to seal">Sealing is press-and-hold because it can’t be undone. Your half goes into the ledger feed.</Step>
        <Step title="Switch seats and seal back">
          Act as the other member and seal for the first. The halves fit and both seats see the match. Each side can then leave one note for the other,
          and the two of you can keep writing in Messages.
        </Step>
      </Steps>
      <Callout title="Show chain">Turn on Show chain to see any screen the way the ledger sees it: no names, only tags, nullifiers and points.</Callout>

      <H2>Live on Preview</H2>
      {ROOM_IS_V1 && (
        <Callout kind="warning" title="v2 room pending">
          The v2 open room is not deployed yet. Until it is, use the Sandbox. It runs the v2 contract.
        </Callout>
      )}
      <p>
        Live mode runs the <L to="/docs/live-room">open room</L> on Midnight Preview. Lace pays the fees and proves each transaction. Your Cleave member
        key is made in the browser and stays there.
      </p>
      <Steps>
        <Step title="Install Lace">Use Chrome or Edge. Create a Midnight wallet and switch it to the Preview network.</Step>
        <Step title="Fund it">
          Get tNIGHT from <L to="https://faucet.preview.midnight.network">faucet.preview.midnight.network</L>, then press Generate tDUST in Lace.
          Registered NIGHT generates DUST, and DUST pays the fees.
        </Step>
        <Step title="Run a proof server">
          <p>Lace proves through a proof server. Run one on your own machine with Docker:</p>
          <Code
            lang="bash"
            code={`docker run -d --name proof-server -p 127.0.0.1:6300:6300 \\
  -v midnight-zk-params:/var/cache/midnight/zk-params \\
  midnightntwrk/proof-server:9.0.2
curl -s localhost:6300/version   # 9.0.2`}
          />
          <p>
            In Lace, set Settings › Midnight › Proof server to <C>Local (http://localhost:6300)</C>. The proof server sees every private input, including
            whom you seal for, so don’t point Lace at a server you don’t run.
          </p>
        </Step>
        <Step title={<>Open <L to="/app?mode=live">/app?mode=live</L> and connect</>}>Press Connect Lace and approve the popup.</Step>
        <Step title="Join the room">
          Pick a handle (2–24 characters: a–z, 0–9, <C>_ . -</C>), fill in your public profile, and press Join. This is one transaction, about 25
          seconds.
        </Step>
        <Step title="Seal for someone">Press Seal next to a handle, hold, and approve in Lace. Proving takes about 6 seconds, inclusion about 25.</Step>
      </Steps>
      <Callout kind="warning" title="Could not reach the proof server">
        Lace must reach <C>localhost:6300</C> from the browser. If a transaction fails with this message, check that the container is running and
        that Lace points at Local.
      </Callout>

      <H2>Get a counterpart to seal back</H2>
      <p>
        The open room has a seeded cast. Whoever holds the cast’s member keys can make one of them seal back from the repo, for example @acme:
      </p>
      <Code lang="bash" code={`npm run room:act -- --as acme --seal <your-handle>`} />
      <p>
        Your client reads the room every 8 seconds. When @acme’s answer lands, the app shows “Someone answered your half. Record it.” Press Record it
        and approve. That runs <C>confirm</C>, the match is recorded, and both of you can see it. After that, each side can leave one note:
      </p>
      <Code lang="bash" code={`npm run room:act -- --as acme --note <your-handle> --text 'Hi!' --contact t.me/acme`} />
      <p>To answer you in Messages, @acme reads the conversation from the relays and sends one message:</p>
      <Code lang="bash" code={`npm run room:act -- --as acme --chat <your-handle> --text 'Hi again'`} />
      <p>
        @acme can also send you a file and stamp it on chain. When you open that file in the app, it shows “Stamped on chain by @acme”:
      </p>
      <Code
        lang="bash"
        code={`npm run room:act -- --as acme --chat <your-handle> --text 'The brief' --file brief.pdf
npm run stamp -- --as acme --for <your-handle> --file brief.pdf`}
      />

      <H2>Back up your key</H2>
      <p>
        After you join, press <strong>Back up key</strong>. It downloads <C>cleave-key-&lt;handle&gt;.json</C> with the room address, your handle, your
        secret scalar and the seals you sent. The key lives in this browser’s local storage. Without it you can’t recognise your inbox, confirm a match, or
        read your notes and conversations, and nobody can recover it for you.
      </p>
      <Callout kind="warning">
        Treat the backup like a password. It is plain text. Anyone with it can act as you and can see everyone you sealed for, including seals that were
        never returned.
      </Callout>

      <H2>Sign out, and back in</H2>
      <p>
        There is no account or password: your seat is the key in this browser. On <strong>Your seat</strong>, <strong>Sign out</strong> downloads your
        backup and then removes the key, your seals and your note drafts (and any attached files) from this browser. Your profile stays in the room. To
        come back, here or on another computer, choose <strong>Restore from a backup</strong> on the front door or on Your seat, and pick the file.{' '}
        <strong>Disconnect Lace</strong> only stops this tab using the wallet; Lace keeps the site allowed until you remove it in Lace’s settings.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const how: DocPage = {
  slug: 'how-it-works',
  title: 'How it works',
  group: 'Protocol',
  summary:
    'Three moves: seal, silence, match. Then a note for the pair, a conversation off chain, and, if either side wants one, a stamp on chain. A target acting alone learns how many people sealed for them, never who.',
  sections: [
    'Keys and membership',
    'Seal',
    'Silence',
    'Match',
    'Why the answer names its envelope',
    'Crossing signals',
    'Notes and profiles',
    'Attachments',
    'Conversations',
    'Stamps',
    'Why the obvious design fails',
    'Rate limits',
  ],
  keywords:
    'jubjub keys merkle historic membership envelope stealth inbox tag nullifier slot pair respond confirm match crossing diffie-hellman dh leak forgery v1 answer note profile leaveNote setProfile rate limit attachment file pdf docx word resume résumé sealFile ref padding conversation conversations messages chat reply talk end-to-end encrypted off chain nostr relay kind 30078 nip-78 schnorr secp256k1 seq deniable stamp stamps stampIndex stampMark sha-256 digest hold to stamp stamped on chain find the block not deniable offer letter agreement',
  Body: () => (
    <>
      <H2>Keys and membership</H2>
      <p>
        Every member has a Jubjub secret scalar <C>sk</C> and a public key <C>pk = sk·G</C>. A room’s operator admits members with{' '}
        <C>admit(handle, pk, profile)</C>. That adds the key to a public directory, to a Merkle tree of members, and stores the member’s public profile.
        A seal proves membership against the tree’s root, which shows that some admitted member acted without showing which one. The tree keeps its past
        roots, so a proof made just before someone else joins still lands.
      </p>
      <p>
        Two members A and B share a point that only they can compute: <C>s = skA·pkB = skB·pkA</C>.
      </p>

      <div className="doc-flow">
        <div>
          <span className="label">A seals for B</span>
          <p>
            Picks a one-time <C>e ≠ 0</C>. Posts the envelope <C>E = e·G</C> under the tag <C>H(1, e·pkB)</C>. Spends a slot nullifier and a pair
            nullifier.
          </p>
        </div>
        <div>
          <span className="label">B, any time later</span>
          <p>
            Scans the inbox with <C>skB</C>: “2 entries are for me”, not who. If B seals for A, B also answers every entry <C>X</C> addressed to B with{' '}
            <C>H(2, X, skB·X, s)</C>.
          </p>
        </div>
        <div>
          <span className="label">A’s client, on sync</span>
          <p>
            Sees B’s answer to <C>E</C>, proves it sealed for B and knows <C>e</C>, and records the match id <C>H(5, s)</C>.
          </p>
        </div>
      </div>

      <H2>Seal</H2>
      <p>The sender runs <C>signal()</C>. In zero knowledge it proves that:</p>
      <ul>
        <li>the sender is in the member tree, and so is the target;</li>
        <li>the sender is not sealing for themselves;</li>
        <li>one of the sender’s 8 slot nullifiers <C>H(3, sk, slot)</C> is unspent, and spends it;</li>
        <li>
          the pair nullifier <C>H(4, sk, target)</C> is unspent, and spends it. It is keyed by the sender’s secret, so the target can’t compute it.
        </li>
      </ul>
      <p>
        It then posts a stealth envelope: a fresh point <C>E = e·G</C> stored under the inbox tag <C>H(1, e·pkB)</C>. Only B can find it, by computing{' '}
        <C>H(1, skB·E)</C>. The one-time key must not be 0. With 0, the envelope would be the identity point, which every member’s scan matches. In the
        same transaction the sender answers up to 4 entries in its own inbox (see <L to="#match">Match</L>).
      </p>

      <H2>Silence</H2>
      <p>
        B’s client scans the inbox with B’s secret key and counts the entries addressed to B. If B acts alone, that count is all B learns. If B never seals
        back, nothing else happens. Every tag, nullifier and answer on the ledger needs a member’s secret scalar, an envelope’s one-time scalar, or the
        pair’s shared point to compute.
      </p>

      <H2>Match</H2>
      <p>
        When B seals for A, B also answers every envelope <C>X</C> addressed to B with <C>H(2, X, skB·X, s)</C>, where <C>s</C> is the point B shares
        with A. The answer means something only to a member who shares <C>s</C>.
      </p>
      <p>
        A’s client sees that answer on its next sync and runs <C>confirm()</C>. The circuit proves three things:
      </p>
      <ul>
        <li>A sealed for B, because A’s pair nullifier is spent;</li>
        <li>
          A knows an <C>e ≠ 0</C> with <C>H(1, e·pkB)</C> in the inbox;
        </li>
        <li>
          <C>H(2, E, e·pkB, s)</C>, with <C>E = e·G</C>, is in the answers.
        </li>
      </ul>
      <p>
        Only <C>skB</C> can post that answer, and B posts it only by sealing for A. The circuit then records <C>H(5, s)</C>. Only the two members can tell
        who that id belongs to.
      </p>
      <Callout title="Three transactions per match">
        A match takes A’s seal, B’s seal and A’s confirm, about 75 seconds on Preview. Clients run <C>pendingActions()</C> on every sync, so the match
        lands no matter who sealed first.
      </Callout>

      <H2>Why the answer names its envelope</H2>
      <p>
        In v1 an answer was <C>H(2, sk·X, s)</C>, without <C>X</C>. The incoming points are private inputs, so a sealer could choose{' '}
        <C>X = (e·skA⁻¹)·pkB</C>. Then <C>skA·X = e·pkB</C>, and A posted the very answer only B should be able to post. A then confirmed a match B never
        sealed for.
      </p>
      <p>
        v2 puts <C>X</C> in the hash, and <C>confirm</C> checks it with <C>X = e·G</C>. A forger now needs <C>skA·e·G = e·skB·G</C>, which means{' '}
        <C>skA = skB</C>. Tests replay the v1 attack and check that v2 refuses it.
      </p>

      <H2>Crossing signals</H2>
      <p>
        If B seals first and A seals later, A’s <C>signal()</C> answers B’s waiting envelope in the same transaction. If both seal before either sees the
        other’s envelope, each client later runs <C>respond()</C>. It requires the caller’s own pair nullifier for that target, so only someone who sealed
        can answer on that pair, and it posts the missing answers. Then <C>confirm()</C> succeeds for whichever side syncs first.
      </p>
      <p>
        Each call answers exactly 4 entries. Unused places are padded with random points, which look the same as real envelopes, so the answers don’t
        reveal how many entries were real.
      </p>

      <H2>Notes and profiles</H2>
      <p>
        <strong>Profiles</strong> are public by design: a headline, a short about, a link, and what the member is open to, in 256 bytes at{' '}
        <C>H(7, pk)</C>. The operator writes the first one at <C>admit</C>. After that, only the key’s owner can change it, with <C>setProfile()</C>.
      </p>
      <p>
        <strong>Notes</strong> are for the pair. Before a match, your note stays on your device. After a match, <C>leaveNote()</C> stores it at{' '}
        <C>H(6, s, author)</C>, encrypted with AES-256-GCM under a key derived from <C>s</C>. Every note is 256 bytes, so the length doesn’t show. Each
        side can leave one note, and it can’t be changed.
      </p>

      <H2>Attachments</H2>
      <p>
        A note can carry one file: a PDF or a Word (<C>.docx</C>) file of up to 2 MB, such as a résumé. That is far too big for the chain, so the file
        is sealed on your device and parked with a file host. Your note carries its address.
      </p>
      <Code
        lang="text"
        title="src/file.ts"
        code={`key  = HKDF-SHA256(ikm = s, salt = "cleave:file:v2", info = author's public key)
blob = 12-byte IV ‖ AES-256-GCM(key, header ‖ file ‖ zeros up to a multiple of 128 KiB)
ref  = the first 16 bytes of SHA-256(blob)`}
      />
      <ul>
        <li>
          <strong>Sealed for the pair.</strong> The key comes from the same <C>s</C> as the notes, under its own salt. The file name and exact size are
          inside the ciphertext. The padding leaves the host only the size to the nearest 128 KiB.
        </li>
        <li>
          <strong>Sent only after a match.</strong> Before a match, the file stays on your device with your draft. It is sealed and uploaded when you send
          your note, right before <C>leaveNote()</C>.
        </li>
        <li>
          <strong>Can’t be swapped.</strong> The ref, kind and size go inside your encrypted note, and only your key can write that note. The reader
          checks that the blob hashes to the ref before decrypting it.
        </li>
        <li>
          <strong>Checked by its bytes.</strong> A PDF must start with <C>%PDF-</C>, and a Word file must be a ZIP holding <C>word/document.xml</C>.
          Renamed files and Word files with macros are refused.
        </li>
      </ul>
      <p>
        The host can withhold a file, sees when it was uploaded, and keeps it for 90 days. See{' '}
        <L to="/docs/privacy#attachments">what the file host sees</L>.
      </p>

      <H2>Conversations</H2>
      <p>
        A note is one each, on chain. To keep talking, a matched pair can write to each other as much as they like, in <strong>Messages</strong>.
        Messages never touch the chain. They travel as signed events on public Nostr relays, so sending one costs no DUST and needs no Lace approval,
        only the member key already in your browser. The chain proves the match and gives the pair its secret <C>s</C>; the relays only carry
        ciphertext.
      </p>
      <Steps>
        <Step title="Match">Conversations open only between members who sealed for each other. Before a match there is no one to write to.</Step>
        <Step title="Open the conversation">
          On the match page, the card under your two handles opens it: <strong>Write to @them</strong>, or <strong>Open conversation</strong> once
          you have written. Or open <strong>Messages</strong> in the sidebar, or in the tab bar on a phone: every match is listed there. The two notes
          from the chain open the thread, and the messages follow.
        </Step>
        <Step title="Write">
          Press <Kbd>Enter</Kbd> to send and <Kbd>Shift</Kbd> <Kbd>Enter</Kbd> for a new line. A message holds up to 2,000 characters. To send a PDF or
          Word file, use the paper clip or drop the file on the box. It is sealed and stored the same way as a note’s file.
        </Step>
        <Step title="Check it went">
          Under your latest message, <C>Sent · 4 relays</C> says how many relays took it. If none did, it says <C>Not sent</C>, with Retry. The line
          under the handle says how many of the five relays are connected.
        </Step>
        <Step title="Stamp a file, if you want a record">
          Messages are deniable. To record a file on chain instead, open it and press <strong>Stamp on chain</strong>. See{' '}
          <L to="#stamps">Stamps</L>.
        </Step>
      </Steps>
      <Code
        lang="text"
        title="src/chat.ts"
        code={`ikm       = s as 64 bytes (x ‖ y), as for notes and files
relay key = HKDF-SHA256(ikm, salt "cleave:chat:v1", info "relay key"), a secp256k1 key both members share
msg key   = HKDF-SHA256(ikm, salt "cleave:chat:v1", info "message key" ‖ author's public key), AES-256-GCM
event     = Nostr kind 30078, signed with the relay key, tags [["d", 16 random bytes]]
content   = IV ‖ AES-256-GCM(msg key, seq ‖ send time ‖ text ‖ optional file ref, padded to 256-byte steps)`}
      />
      <ul>
        <li>
          <strong>Only the pair.</strong> Both members derive the same keys from <C>s</C>, and nobody else can. The app reads and writes a thread only
          for mutual pairs, so a message to someone who isn’t a match is never read.
        </li>
        <li>
          <strong>Relays carry ciphertext.</strong> A relay can’t read a message or tell who is in the pair. Both of you sign with the same key, so the
          stored events don’t say which of you wrote each one, but the relay that receives a message sees which connection, and so which IP address,
          sent it. Anyone can read when each message was sent and its size to the nearest 256 bytes: the relays are public.
        </li>
        <li>
          <strong>Can’t be forged or changed by a relay.</strong> Every event is signed, and its ciphertext is bound to it. A relay can hold a message
          back but can’t alter one. Each message goes to five relays, and the app reads from all of them. A relay that sends forged events is cut off
          for ten minutes.
        </li>
        <li>
          <strong>Gaps show.</strong> Each side numbers its messages from 1. If one of theirs hasn’t arrived while a later one has, the app says so. It
          also remembers the highest number it has seen from each side, so a message that later disappears from the relays shows as missing.
        </li>
        <li>
          <strong>Deniable.</strong> Both of you can derive both message keys, so a message doesn’t prove to anyone else which of you wrote it. The
          same keys let either of you replace or delete any message in the thread on the relays.
        </li>
      </ul>
      <p>
        Cleave runs no relay and keeps no message. Relays may drop old events, and there is no forward secrecy: anyone who gets either member key can
        read every message still on the relays. In the Sandbox the relay lives in the tab, with the same crypto, and a cast member you match with
        writes back to your first two messages. See <L to="/docs/privacy#conversations">what relays see</L>.
      </p>

      <H2>Stamps</H2>
      <p>
        A conversation is deniable on purpose. Sometimes one side wants the opposite, for an offer letter or a signed agreement: a record that can’t be
        denied. After a match, either member can stamp a file on chain. It is optional, and one file at a time.
      </p>
      <Code
        lang="text"
        title="src/stamp.ts"
        code={`digest = SHA-256(the plaintext file), computed on your device and never posted
index  = H(8, s, author, digest), with author the caller's own public key
value  = stampMark(), the same fixed 256 bytes for every stamp, stored in notes at index`}
      />
      <p>
        <C>stamp(digest)</C> runs only for a recorded match, and once per author and file. It takes the author from the caller’s secret scalar, so
        nobody can stamp in someone else’s name. Only the pair knows <C>s</C>, so only the other member can recompute the index from a file they hold
        and look it up. The block the entry lands in dates it.
      </p>
      <Steps>
        <Step title="Open the file">
          On any file in a conversation or a note, yours or theirs, press <strong>Stamp on chain</strong> (or <strong>Add your stamp</strong> when
          your match already stamped it). A sheet says what the stamp records and what it makes public.
        </Step>
        <Step title="Hold to stamp">
          Press and hold, as with Hold to seal, because a stamp can’t be undone. On Live, Lace asks for one approval, about 0.3 DUST. The Sandbox
          needs no wallet and no fee.
        </Step>
        <Step title="See it on the file">
          When either of you opens a stamped file, the app hashes it and shows “Stamped on chain by @x”, “by you”, or “by you and @x”, with the block
          when the app knows it.
        </Step>
      </Steps>
      <ul>
        <li>
          <strong>Stamped is not sent.</strong> A stamp records that the author had a file with that digest and chose to record it for the match. It
          does not prove the file was sent, received or read. Stamping a file you received is how you acknowledge that you hold exactly that file.
        </li>
        <li>
          <strong>Not deniable.</strong> Only the author’s key could have written that index, so within the pair a stamp can’t be denied.
        </li>
        <li>
          <strong>Seen, not read.</strong> Anyone can tell that someone in a match stamped something, and when. Not who, and not which file. See{' '}
          <L to="/docs/privacy#stamps">what a stamp shows</L>.
        </li>
      </ul>
      <p>
        The room gained <C>stamp</C> after it was deployed. One maintenance transaction added the circuit to the live v2 room, with the same address,
        members, matches and notes. See <L to="/docs/contract#stampdigest">stamp(digest)</L>.
      </p>

      <H2>Why the obvious design fails</H2>
      <p>
        The textbook design gives both people the same Diffie-Hellman secret and posts a tag <C>H(s)</C>. When both sides post it, it is a match. The
        problem is that the target can compute <C>H(skB·pkX)</C> for every member X and check whether that tag is already on the ledger. That reveals
        who likes them before they commit to anything.
      </p>
      <p>
        More generally, any scheme where the second signal alone completes the match leaks this way, because the target can simulate their own signal
        offline and check whether it would match. Cleave avoids this with one-time envelopes the target can count but not attribute, and a separate
        confirm step that only the original sender can run.
      </p>

      <H2>Rate limits</H2>
      <Table
        head={['Limit', 'Enforced by', 'Why']}
        rows={[
          ['8 seals per key', 'Slot nullifier H(3, sk, slot), slot < 8', 'Stops one key from sealing for everyone. It is per key, not per person.'],
          ['One seal per pair', 'Pair nullifier H(4, sk, target)', 'Stops double sealing. The target can’t compute it.'],
          ['One handle per key', 'admit refuses a key that already has a profile', 'Stops decoy handles and profile overwrites.'],
          ['One note per side', 'Note index H(6, s, author)', 'A note can’t be overwritten, by the partner or by its author.'],
          ['One stamp per file and side', 'Stamp index H(8, s, author, digest)', 'A stamp is written once. Another file, or the other side, has its own index.'],
          ['1,024 members per room', 'memberCount.lessThan(1024) in admit', 'The member tree has depth 10.'],
        ]}
      />
    </>
  ),
};

/* ------------------------------------------------------------------ */

const privacy: DocPage = {
  slug: 'privacy',
  title: 'Privacy model',
  group: 'Protocol',
  summary: 'What each seat can see, what Cleave does not hide, and the limits we do not defend.',
  sections: [
    'What each seat can see',
    'What Cleave does not hide',
    'Limits',
    'Timing',
    'Attachments',
    'Conversations',
    'Stamps',
    'What leaves your device',
  ],
  keywords:
    'who sees what chain target bystander operator helper second key sybil collusion withhold timing correlation feed leak link proof server local storage threat model attachment file host blob upload pdf docx resume résumé expiry conversation messages chat nostr relay ip address deniable forward secrecy retention stamp stamps sha-256 digest not deniable find the block indexer deployer maintenance key verifier key ContractUpdate permanence',
  Body: () => (
    <>
      <H2>What each seat can see</H2>
      <Table
        head={['', 'You', 'Them (the target)', 'The chain', 'Everyone else']}
        rows={[
          ['You sealed for @acme', 'Yes', '“Someone did”, plus a count', 'An envelope point and tag', '“A member sealed for someone”'],
          ['Who sealed for you', 'A count only', '—', 'Unlinkable tags', '—'],
          ['You and @acme both sealed', '✓ @acme', '✓ you', 'A match id, linked to the two seals', '“A match happened”'],
          [
            'Interest that was never returned',
            'Only you',
            <>
              <strong>Not alone.</strong> With a second key or a helper, yes (see <L to="#limits">Limits</L>).
            </>,
            'Not readable',
            'Not readable',
          ],
          ['Which member sealed', 'You', 'Unknown', 'A membership proof', 'Unknown, except by timing'],
          ['Your membership and profile', 'Yes', 'Public', 'Directory entry, tree leaf, profile', 'Public'],
          [
            'You stamped a file for your match',
            'Yes',
            'Yes, if they hold the same file',
            'The match id, a stamp index and a fixed marker',
            '“Someone in a match stamped something”',
          ],
        ]}
      />

      <H2>What Cleave does not hide</H2>
      <ul>
        <li>
          <strong>Which circuit ran, and when.</strong> Every transaction’s circuit (<C>admit</C>, <C>signal</C>, <C>respond</C>, <C>confirm</C>,{' '}
          <C>leaveNote</C>, <C>setProfile</C>, <C>stamp</C>) and block are public.
        </li>
        <li>
          <strong>Handles and profiles.</strong> They are public by design, so members have someone to pick.
        </li>
        <li>
          <strong>Which two seals became a match.</strong> <C>respond</C> and <C>confirm</C> show the caller’s pair nullifier, so anyone can tie a{' '}
          <C>respond</C> to the seal it serves, and a match to the two seals that made it. This links transactions to each other, not to names.
        </li>
        <li>
          <strong>Counts.</strong> Members, seals and matches are public. Each member can also count the envelopes addressed to them.
        </li>
        <li>
          <strong>That someone in a match stamped a file.</strong> A stamp shows its match id, as a note does, so anyone can count a match’s stamps and
          see when each was made. Not who stamped, and not which file. See <L to="#stamps">Stamps</L>.
        </li>
      </ul>

      <H2>Limits</H2>
      <H3>A second key or a helper can test a seal</H3>
      <p>
        Your client answers every envelope in your inbox, in every pair you sealed for. Say a helper seals for you and hands its one-time key to someone
        else, T. T can then compute your answer to the helper’s envelope in the you–T pair and look for it on the ledger. It is there exactly when you
        sealed for T. T never seals.
      </p>
      <p>
        In a closed room, this takes two members working together, one person with two keys, or the operator plus one member. In the open room, anyone
        can make a second key. No change to the answer hash fixes this. A full fix needs a different tool, such as MPC, threshold encryption or a trusted
        enclave. So we state the promise as: <strong>hidden from a target acting alone</strong>. A test in the repo shows the limit is real.
      </p>
      <H3>The first to learn can hold back</H3>
      <p>
        A modified client can seal back without answering your envelope, read your client’s answer to theirs, and record the match later, or never. Each
        key’s 8 seals limit how often it can do this. A fair exchange needs a trusted or threshold matchmaker.
      </p>
      <H3>The operator</H3>
      <p>
        The operator admits members, so they see the directory. They can’t see seals or read notes. But they can admit extra keys, which is enough for the
        helper test above, and they can’t remove anyone.
      </p>
      <H3>The deployer’s maintenance key</H3>
      <p>
        The deployer also holds the contract’s maintenance key: one key, threshold 1. It is not the room admin secret. With it the deployer can add,
        replace or remove any circuit. We used it once, to add <C>stamp</C> to the live v2 room. Every use is a public <C>ContractUpdate</C>{' '}
        transaction. So a stamp is permanent only as long as that key is not used against it: the same key could add a circuit that erases entries in{' '}
        <C>notes</C>.
      </p>
      <H3>The open room</H3>
      <p>
        Its admin secret is public, so anyone can admit as many keys as they like. That breaks the 8-seal limit, inflates counts, and lets anyone fill all
        1,024 places. Treat it as a demo.
      </p>
      <p>
        The full list, with the circuit and assert behind each line, is in the <L to={THREATS}>threat model</L>.
      </p>

      <H2>Timing</H2>
      <p>
        Every transaction’s circuit and block are public. The app’s ledger feed lists them one by one, with their public bytes. In a quiet room this makes
        it easy to see “someone joined, then a seal landed”, which can name the sender.
      </p>
      <p>
        Our own first human match shows it. On the v1 open room, a new member joined after about 5,000 quiet blocks, and a match followed within 160
        blocks. Batching, random delays and cover traffic would help. None of them is built yet.
      </p>
      <Callout title="Why pair nullifiers are keyed by the sender">
        An early draft used <C>H(4, s, me)</C>. The target knows <C>s</C> for every member, so it could test which members had sealed for it. The
        contract uses <C>H(4, sk, target)</C>, keyed by the sender’s secret scalar, which the target never has.
      </Callout>

      <H2>Attachments</H2>
      <p>
        A file attached to a note goes to the file host, <C>/api/file</C> on the site that serves the app. Whoever hosts the app runs it, which for a
        real room is its operator. In the Sandbox the host is in memory, so nothing leaves the browser.
      </p>
      <Table
        head={['The file host sees', 'The file host can’t']}
        rows={[
          ['Padded ciphertext and its ref', 'Read the file. It never sees a key, a file name or a member key.'],
          ['The size, to the nearest 128 KiB', 'Tie the file to a person, a pair or a match from the data alone.'],
          [
            'When it was uploaded and fetched, and from which IP address',
            'Swap it. The reader checks the ref in the note first, and only the author can write the author’s note.',
          ],
        ]}
      />
      <p>
        The host can withhold or delete a file, and files expire after 90 days. The upload happens moments before the <C>leaveNote</C> transaction, so
        a host that also watches the chain could link the two. That links an upload to a note, not to people, unless the timing or the IP address names
        them.
      </p>
      <p>
        A file from your match is still a file from a stranger. Types are checked from the bytes, and Word files with macros are refused. But a PDF can
        still target a bug in the program that opens it, so the app opens it in the browser’s own viewer and never renders it itself.
      </p>

      <H2>Conversations</H2>
      <p>
        Messages between a matched pair travel over five public Nostr relays, sealed for the pair. Other people run the relays. Cleave runs none and
        stores no message.
      </p>
      <Table
        head={['A relay sees', 'A relay can’t']}
        rows={[
          ['One key per pair, the same for both members', 'Tell who is in the pair'],
          ['When each message was sent, and its size to the nearest 256 bytes', 'Read the text, a file’s ref or the message numbers'],
          [
            'Each client’s IP address, the threads it reads, and which connection published each message',
            'Forge or change a message. It can hold one back; the app shows the gap once a later one arrives.',
          ],
        ]}
      />
      <p>
        The app reads all your threads over one connection per relay, which links them to each other, and to your IP address, at that relay. Both of
        you read the same thread, so a relay can also tell which two addresses share it, and which of the two published each message. The stored
        events are public: anyone can download every thread’s key, message times and sizes, for as long as the relays keep them. The only link to
        your match on chain is timing: a new thread that starts right after a <C>confirm</C> in a quiet room.
      </p>
      <ul>
        <li>
          <strong>Only mutual pairs.</strong> The app reads and writes a thread only after a recorded match, so a message to someone who isn’t a match
          is never read. The double blind holds.
        </li>
        <li>
          <strong>Deniable.</strong> Both of you can derive both message keys, so either of you could have written any message, and a message doesn’t
          prove to anyone else who wrote it. In the app, “you” and “them” are labels for the honest case: your match could write a message that your
          app shows as yours.
        </li>
        <li>
          <strong>No forward secrecy.</strong> The keys come from your two member keys and never change. If either key leaks, every message still on
          the relays can be read.
        </li>
        <li>
          <strong>Kept by the relays, not by Cleave.</strong> Each message goes to five relays. They may keep it for years or drop it at any time. The
          app has no edit or delete, but your match holds the same relay key and can replace or delete any message in the thread on the relays. A
          message this device has seen that later disappears shows as missing.
        </li>
      </ul>

      <H2>Stamps</H2>
      <p>
        A stamp is an opt-in, permanent record on Midnight that one member of a match had a file with a given SHA-256, and chose to record it for that
        match. Conversations are deniable by design. A stamp is the opposite, and only on request.
      </p>
      <Table
        head={['Anyone can see', 'Nobody outside the pair can see']}
        rows={[
          [
            <>
              That <C>stamp</C> ran, and the match id <C>H(5, s)</C>, as for <C>leaveNote</C>
            </>,
            'The file or its SHA-256. The digest is computed on your device and never posted.',
          ],
          ['The stamp index and a fixed marker, the same 256 bytes for every stamp', 'Which of the two members stamped'],
          ['The block, and the wallet that paid the fee', 'Which file a stamp is for. Without s and the file, an index connects to nothing.'],
        ]}
      />
      <p>
        So anyone can count a match’s stamps and see when each was made. Stamps by the same pair link to each other and to that match’s{' '}
        <C>confirm</C> and notes. If a match id is known to belong to particular people, its stamps can be tied to that pair, though not to one side of
        it. In the app’s ledger feed a stamp shows as <C>stamp</C>, with its stamp index and “stamp marker (fixed)”. It is not counted as a note.
      </p>
      <ul>
        <li>
          <strong>Only the pair can check.</strong> The other member recomputes <C>H(8, s, author, SHA-256(file))</C> from the file they hold and looks
          it up.
        </li>
        <li>
          <strong>Only the author can make one.</strong> The index uses the caller’s own public key, so nobody can stamp in someone else’s name.
        </li>
        <li>
          <strong>Not deniable.</strong> Within the pair, only the author’s key could have written that index. If the other member reveals <C>s</C>, a
          third party can recompute the index and find it on chain. But <C>s</C> also opens the pair’s notes, so revealing it gives away more than the
          stamp.
        </li>
        <li>
          <strong>Stamped is not sent.</strong> A stamp records that the author had the file and chose to record it for the match, at that block. It
          does not prove the file was sent, received or read, or who wrote it. Either member can stamp any file, including one they received.
        </li>
        <li>
          <strong>Dated from your own feed.</strong> By default the app dates a stamp from what it has seen itself: the block of your own stamp
          transaction, or the poll in which a stamp it recognises appeared. <strong>Ask the indexer for the block</strong> asks the public indexer, only when you
          press it. Its reads converge on the stamp’s block, which shows the indexer which stamp, and so which match, you are checking.
        </li>
        <li>
          <strong>Permanent as long as the deployer allows.</strong> <C>stamp</C> was added to the live room with the deployer’s maintenance key, and
          the same key could add, replace or remove circuits, including one that erases entries in <C>notes</C>. Stamp indices are public map keys, so
          erasing one needs no secret. The key can’t write a stamp in a real member’s name, because the index needs the pair’s secret. See{' '}
          <L to="#the-deployers-maintenance-key">The deployer’s maintenance key</L>.
        </li>
      </ul>

      <H2>What leaves your device</H2>
      <Table
        head={['Value', 'Where it lives']}
        rows={[
          ['Secret scalar sk', 'Your device only: local storage and your backup file, in plain text'],
          ['Who you sealed for, and each envelope’s one-time e', 'Your device only, in plain text. Each e is derived from sk and the target, so sk alone can rebuild it'],
          ['Your note draft, before a match', 'Your device only'],
          ['A file attached to your draft, before a match', 'Your device only'],
          ['Slot number, incoming entries', 'Your device only (witnesses slot, incoming)'],
          ['The SHA-256 of a file you stamp', 'Your device only (the stamp circuit’s private argument)'],
          ['Every private input above, while proving', 'Your proof server. Run it on your own machine.'],
          ['Handle, public key, profile', 'Public ledger (directory, members, profiles)'],
          ['Inbox tag and envelope point', 'Public ledger (inbox)'],
          ['Slot and pair nullifiers', 'Public ledger (spent)'],
          ['Answers H(2, X, sk·X, s)', 'Public ledger (responses)'],
          ['Match id H(5, s)', 'Public ledger (matches)'],
          ['Your note, after a match', 'Public ledger (notes), encrypted for the pair, 256 bytes'],
          [
            'Your stamp, if you make one',
            'Public ledger (notes): a fixed marker at H(8, s, author, digest). The transaction also shows the match id. Permanent, and not deniable.',
          ],
          ['Your attached file, after a match', 'The file host, sealed for the pair and padded, for 90 days. Its ref is inside your note.'],
          ['Your messages, after a match', 'Five public Nostr relays, sealed for the pair and padded to 256-byte steps. Cleave keeps no copy.'],
          ['A file sent in a message', 'The file host, sealed for the pair and padded, for 90 days. Its ref is inside the message.'],
          ['When you last read each conversation', 'Your device only (local storage): two times and two message numbers per thread, never a message'],
        ]}
      />
      <p>
        On v1, the end-to-end run on Preview checked this directly: none of the 9 new ledger values after a seal contained a member key.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const contract: DocPage = {
  slug: 'contract',
  title: 'Contract reference',
  group: 'Reference',
  summary: 'contract/cleave.compact (v2): ledger, witnesses, circuits, hashing, and every assert message.',
  sections: ['Ledger', 'Witnesses', 'Circuits', 'Domain tags', 'Hashing', 'Errors', 'The signal circuit'],
  keywords:
    'compact ledger witnesses circuits admit signal respond confirm leaveNote setProfile stamp stampIndex stampMark digest sha-256 profiles notes version domain tags hashing transientHash persistentHash nullifier historic merkle tree admin sealed errors assert prover key proving time maintenance authority verifier key ContractUpdate upgrade',
  Body: () => (
    <>
      <p>
        The contract is <L to={`${REPO}/blob/main/contract/cleave.compact`}>contract/cleave.compact</L>, written for Compact language 0.28 (toolchain
        0.36.1, ledger 9). This page covers v2. v1 was called <C>mutual</C>, and its rooms on Preview are superseded.
      </p>

      <H2>Ledger</H2>
      <Table
        mono={[0, 1]}
        head={['Field', 'Type', 'Holds']}
        rows={[
          ['version', 'sealed Uint<8>', 'The contract version, 2.'],
          ['admin', 'sealed Bytes<32>', 'The operator key, persistentHash("cleave:admin", secret). Set once in the constructor.'],
          ['members', 'HistoricMerkleTree<10, JubjubPoint>', 'Admitted member keys. Proofs against any past root hide which member acts.'],
          ['directory', 'Map<Bytes<32>, JubjubPoint>', 'Public handle → public key.'],
          ['memberCount', 'Counter', 'Members admitted (at most 1,024).'],
          ['profiles', 'Map<Bytes<32>, Vector<8, Bytes<32>>>', 'H(7, pk) → public profile, 256 bytes. A row exists only for admitted keys.'],
          ['inbox', 'Map<Bytes<32>, JubjubPoint>', 'Inbox tag → envelope point E.'],
          ['spent', 'Set<Bytes<32>>', 'Slot and pair nullifiers.'],
          ['responses', 'Set<Bytes<32>>', 'Answers H(2, X, sk·X, s).'],
          ['matches', 'Set<Bytes<32>>', 'Match ids H(5, s).'],
          [
            'notes',
            'Map<Bytes<32>, Vector<8, Bytes<32>>>',
            'H(6, s, author) → note, AES-256-GCM, 256 bytes. Stamps share the map: H(8, s, author, digest) → stampMark().',
          ],
          ['signalCount', 'Counter', 'Seals made.'],
          ['matchCount', 'Counter', 'Matches recorded.'],
        ]}
      />

      <H2>Witnesses</H2>
      <p>
        Private inputs, implemented in <C>contract/witnesses.ts</C>. They read the member’s private state, which never leaves the device except to the
        proof server. The SDK fills <C>call</C> before each circuit call.
      </p>
      <Table
        mono={[0, 1]}
        head={['Witness', 'Returns', 'Source']}
        rows={[
          ['adminSecret()', 'Bytes<32>', 'privateState.adminSecret (operator only)'],
          ['secretKey()', 'JubjubScalar', 'privateState.secretKey'],
          ['target()', 'JubjubPoint', 'privateState.call.target'],
          ['ephemeral()', 'JubjubScalar', 'privateState.call.ephemeral'],
          ['slot()', 'Uint<8>', 'privateState.call.slot'],
          ['incoming()', 'Vector<4, JubjubPoint>', 'privateState.call.incoming (exactly 4, padded)'],
          ['memberPath(pk)', 'MerkleTreePath<10, JubjubPoint>', 'ledger.members.findPathForLeaf(pk)'],
        ]}
      />
      <Code
        lang="ts"
        title="contract/witnesses.ts"
        code={`export interface CleavePrivateState {
  readonly adminSecret?: Uint8Array;   // operator only
  readonly secretKey?: bigint;         // the member's Jubjub scalar
  readonly outgoing: readonly OutgoingSignal[];
  readonly call?: {
    readonly target: JubjubPoint;
    readonly ephemeral: bigint;
    readonly slot: number;
    readonly incoming: readonly JubjubPoint[];
  };
}`}
      />

      <H2>Circuits</H2>
      <Table
        mono={[0, 1, 2, 3]}
        head={['Circuit', 'Prover key', 'Proving (v2, Preview)', 'Fee (DUST)']}
        rows={[
          ['admit', '24.6 MB', '4.6–5.0 s', '0.21–0.49'],
          ['signal', '24.7 MB', '5.3–6.1 s', '0.24–0.53'],
          ['respond', '4.2 MB', '1.4–1.6 s', '0.23–0.26'],
          ['confirm', '4.2 MB', '1.3–1.4 s', '0.31–0.33'],
          ['leaveNote', '2.1 MB', '0.8 s', '0.26–0.65'],
          ['setProfile', '2.1 MB', '—', '—'],
          ['stamp', '2.1 MB', '0.8 s', '0.26'],
        ]}
      />
      <p className="doc-note">
        Proving times are from the v2 room’s seed run and its first stamp on Preview (proof server 9.0.2, in a codespace). Fees are the indexer’s paid
        fees across the room’s transactions. <C>setProfile</C> hasn’t run on Preview yet. Every transaction is in <L to={EVIDENCE}>EVIDENCE.md</L>.
      </p>
      <H3>admit(handle, pk, profile)</H3>
      <p>
        Operator only. Checks the admin key, that the handle is free, that the key is valid (not the identity point) and not already in the room, and that
        the room has space. Then it adds the key to the directory and the tree and stores the profile.
      </p>
      <H3>setProfile(profile)</H3>
      <p>Rewrites the caller’s own profile. The key comes from the caller’s secret scalar, and only admitted keys have a profile to rewrite.</p>
      <H3>signal()</H3>
      <p>
        Seals a half for <C>target()</C>. Proves membership of both sides, spends a slot nullifier and a pair nullifier, posts the envelope (one-time key
        not 0), and answers 4 incoming entries.
      </p>
      <H3>respond()</H3>
      <p>
        Answers entries that arrived after the caller sealed for <C>target()</C>. Requires the caller’s own pair nullifier for that target.
      </p>
      <H3>confirm()</H3>
      <p>
        Requires the caller’s pair nullifier, a one-time key <C>e ≠ 0</C> whose inbox tag <C>H(1, e·pkT)</C> exists, and the target’s answer{' '}
        <C>H(2, e·G, e·pkT, s)</C>. Then it records <C>H(5, s)</C> once and increments <C>matchCount</C>.
      </p>
      <H3>leaveNote(note)</H3>
      <p>
        Requires a recorded match with <C>target()</C>. Stores the note once at <C>H(6, s, publicKey(sk))</C>, so each side can write only its own
        place.
      </p>
      <H3>stamp(digest)</H3>
      <p>
        Optional. Requires a recorded match with <C>target()</C>. Writes the fixed marker <C>stampMark()</C> once at{' '}
        <C>H(8, s, publicKey(sk), digest)</C> in <C>notes</C>, where <C>digest</C> is the file’s SHA-256, so each side can stamp a file once. The
        author comes from the caller’s secret scalar, so nobody can stamp in someone else’s name. The digest is a private argument and is never posted.
        A stamp records that the author had the file, not that it was sent or received.
      </p>
      <Callout title="Added after deployment">
        The v2 room was deployed with six circuits. <C>stamp</C> was added to the live room later, through the contract’s maintenance authority: one
        key, held by the deployer, threshold 1. One <C>ContractUpdate</C> transaction at block 293,463 inserted only <C>stamp</C>’s verifier key. The
        address, members, matches and notes stayed as they were, and the six existing circuits’ keys are byte-identical. The same key could add, replace
        or remove circuits. See <L to="/docs/privacy#the-deployers-maintenance-key">the deployer’s maintenance key</L>.
      </Callout>
      <p>
        The contract also exports pure circuits used off-chain through <C>pureCircuits</C>: <C>adminKey</C>, <C>publicKey</C>, <C>dh</C>, <C>h1</C>,{' '}
        <C>h2</C>, <C>h3</C>, <C>inboxTag</C>, <C>responseTag</C>, <C>slotNullifier</C>, <C>pairNullifier</C>, <C>matchId</C>, <C>noteIndex</C>,{' '}
        <C>profileKey</C>, <C>stampIndex</C> and <C>stampMark</C>.
      </p>

      <H2>Domain tags</H2>
      <Table
        mono={[0, 1]}
        head={['Tag', 'Value', 'Meaning']}
        rows={[
          ['1', 'H(1, e·pkB)', 'Inbox tag. B finds it as H(1, skB·E).'],
          ['2', 'H(2, X, sk·X, s)', 'Answer to envelope X, meaningful only to the pair that shares s. Naming X stops forged answers.'],
          ['3', 'H(3, sk, slot)', 'Slot nullifier, one of 8 per key.'],
          ['4', 'H(4, sk, target)', 'Pair nullifier, keyed by the sender’s secret.'],
          ['5', 'H(5, s)', 'Match id. Symmetric, so both members compute it.'],
          ['6', 'H(6, s, author)', 'Where the author’s note for the pair lives.'],
          ['7', 'H(7, pk)', 'Where a member’s public profile lives.'],
          ['8', 'H(8, s, author, digest)', 'Where the author’s stamp of a file for the pair lives. digest is the file’s SHA-256.'],
        ]}
      />

      <H2>Hashing</H2>
      <p>
        Hashes use <C>transientHash</C> over <C>Field</C> vectors, then <C>upgradeFromTransient</C> to <C>Bytes&lt;32&gt;</C>. The proving backend
        can’t hash a <C>JubjubPoint</C> directly, so points are hashed by their affine coordinates (<C>jubjubPointX</C>, <C>jubjubPointY</C>) and
        scalars are cast to <C>Field</C>. Every hash starts with its domain tag. <C>stampIndex</C> also hashes the 32-byte digest, which enters as two
        field elements, so every byte of it counts. The admin key uses <C>persistentHash</C>.
      </p>
      <Callout kind="warning" title="Known limit">
        <C>transientHash</C> values aren’t guaranteed stable across network upgrades. A ledger upgrade could make stored tags unrecomputable. Moving to{' '}
        <C>persistentHash</C> over field encodings is the fix.
      </Callout>

      <H2>Errors</H2>
      <Table
        mono={[0]}
        head={['Assert message', 'Circuit', 'When']}
        rows={[
          ['Only the admin can do this', 'admit', 'The admin secret is wrong.'],
          ['Handle already taken', 'admit', 'The handle is in the directory.'],
          ['Not a valid key', 'admit', 'The key is the identity point, whose secret is 0.'],
          ['Key already in the room', 'admit', 'The key was admitted before, under any handle.'],
          ['Directory is full', 'admit', '1,024 members already.'],
          ['Join the room first', 'setProfile', 'The caller’s key was never admitted.'],
          ['Path is not for this key', 'signal', 'The Merkle path’s leaf is a different key.'],
          ['Not a member', 'signal', 'The path’s root is not a root of the member tree.'],
          ['You can’t seal for yourself', 'signal', 'Target equals the sender.'],
          ['No seals left', 'signal', 'Slot index is 8 or more.'],
          ['Seal slot already used', 'signal', 'That slot nullifier is spent.'],
          ['You already sealed for them', 'signal', 'The pair nullifier is spent.'],
          ['Bad ephemeral', 'signal, confirm', 'The one-time key is 0.'],
          ['Reused ephemeral', 'signal', 'That inbox tag already exists.'],
          ['You haven’t sealed for them', 'respond, confirm', 'The caller’s pair nullifier for this target is not spent.'],
          ['No such seal', 'confirm', 'No envelope with this one-time key for this target.'],
          ['Not mutual (yet)', 'confirm', 'The target has not answered this envelope.'],
          ['Already matched', 'confirm', 'The match id is already recorded.'],
          ['Not a match', 'leaveNote', 'No recorded match with this target.'],
          ['Note already left', 'leaveNote', 'The caller already left a note for this pair.'],
          ['Not a match', 'stamp', 'No recorded match with this target.'],
          ['Already stamped', 'stamp', 'The caller already stamped this file for this pair.'],
        ]}
      />
      <p>To watch the contract refuse the classic attacks with these messages, open <L to="/app?page=cheat">Try to cheat</L> in the Sandbox.</p>

      <H2>The signal circuit</H2>
      <Code
        lang="compact"
        title="contract/cleave.compact"
        code={`export circuit signal(): [] {
  const sk = secretKey();
  const me = publicKey(sk);
  requireMember(me);
  const t = target();
  requireMember(t);
  assert(disclose(t != me), "You can't seal for yourself");

  // Rate limit: one of SLOTS seals per member.
  const i = slot();
  assert(disclose(i < 8), "No seals left");
  const nSlot = disclose(slotNullifier(sk, i as Field));
  assert(!spent.member(nSlot), "Seal slot already used");
  spent.insert(nSlot);

  // One seal per (sender, target) pair.
  const s = dh(t, sk);
  const nPair = disclose(pairNullifier(sk, t));
  assert(!spent.member(nPair), "You already sealed for them");
  spent.insert(nPair);

  // The envelope, which only the target can find. e = 0 would make the
  // envelope the identity point, which every member's scan matches.
  const e = ephemeral();
  assert(disclose((e as Field) != (0 as Field)), "Bad ephemeral");
  const tag = disclose(inboxTag(dh(t, e)));
  assert(!inbox.member(tag), "Reused ephemeral");
  inbox.insert(tag, disclose(publicKey(e)));

  postResponses(sk, s);
  signalCount.increment(1);
}`}
      />
    </>
  ),
};

/* ------------------------------------------------------------------ */

const sdk: DocPage = {
  slug: 'sdk',
  title: 'SDK',
  group: 'Reference',
  summary:
    'src/cleave.ts, src/profile.ts, src/note.ts, src/file.ts, src/chat.ts and src/stamp.ts: keys, inbox scanning, profiles, notes, attachments, conversations, stamps, and the private state each circuit call needs. Browser-safe.',
  sections: [
    'Constants',
    'Keys and handles',
    'Reading the ledger',
    'Preparing calls',
    'Profiles and notes',
    'Attachments',
    'Conversations',
    'Stamps',
    'The sync loop',
  ],
  keywords:
    'typescript api functions newIdentity myInbox admirerCount slotsLeft alreadySignalled isMatched isMutual answerTag canConfirm prepareSignal prepareRespond prepareConfirm prepareNote pendingActions padIncoming unanswered handleBytes encodeProfile decodeProfile profileOf sealNote openNote pairNotes sealFile openFile toAttachment blobRef FileHost httpFileHost MemoryFileHost attachmentProblems sniffKind cleanName describeFile FILE_MAX FILE_BUCKET FILE_ACCEPT attachment pdf docx chatKeys sealChat openChat chatProblems chatSize nextSeq orderThread nostrTransport MemoryTransport ChatTransport verifyEvent CHAT_RELAYS CHAT_TEXT_MAX conversation messages nostr relay stamp stamps fileDigest stampIndexOf isStamped pairStamps stampProblem prepareStamp stampArgs stampLiveOn hasStampCircuit noteCounts isStampHex firstBlockWith DIGEST_BYTES sha-256 digest indexer',
  Body: () => (
    <>
      <p>
        Every hash and curve operation in the SDK goes through the contract’s exported pure circuits, so off-chain values match the circuit exactly. It
        uses Web Crypto and runs in Node and the browser. The Sandbox, the Live engine and the scripts all use it.
      </p>

      <H2>Constants</H2>
      <Table
        mono={[0, 1]}
        head={['Name', 'Value', 'Notes']}
        rows={[
          ['SLOTS', '8', 'Seals per key. Must match i < 8 in the contract.'],
          ['INCOMING', '4', 'Entries answered per call. Must match Vector<4>.'],
          ['JUBJUB_ORDER', '0x0e7db4ea…6f72cb7n', 'Order of the Jubjub prime-order subgroup.'],
          ['PROFILE_BYTES', '256', 'src/profile.ts. 8 cells of 32 bytes.'],
          ['NOTE_BYTES', '256', 'src/note.ts. 12-byte IV, ciphertext and tag.'],
          ['NOTE_LIMITS', '{ text: 160, contact: 40 }', 'src/note.ts. Bytes of UTF-8. v1 notes allowed 180 bytes of text.'],
          ['FILE_MAX', '2 MiB', 'src/file-format.ts. The largest file you can attach.'],
          ['FILE_BUCKET', '128 KiB', 'Sealed files are padded to a multiple of this, at most 17 steps.'],
          ['REF_BYTES', '16', 'A sealed file’s ref: the first 16 bytes of SHA-256 over the blob.'],
          ['CHAT_TEXT_MAX', '2000', 'src/chat.ts. Characters in a message. CHAT_BYTES_MAX caps it at 6,000 bytes of UTF-8.'],
          ['CHAT_PAD', '256', 'src/chat.ts. Message plaintexts are padded to a multiple of this.'],
          ['DIGEST_BYTES', '32', 'src/stamp.ts. A SHA-256 digest, and the stamp circuit’s Bytes<32> argument.'],
        ]}
      />

      <H2>Keys and handles</H2>
      <Code
        lang="ts"
        code={`newIdentity(): { secretKey: bigint; publicKey: JubjubPoint }
randomScalar(): bigint                       // uniform in [1, order)
publicKey(sk: bigint): JubjubPoint           // sk·G
pairSecret(sk: bigint, them: JubjubPoint): JubjubPoint  // s = sk·pkThem
handleBytes(handle: string): Uint8Array      // UTF-8, 1–32 bytes, zero-padded
handleString(b: Uint8Array): string`}
      />
      <p>Keep <C>secretKey</C> on the device. Share <C>publicKey</C> with the room’s operator to be admitted.</p>

      <H2>Reading the ledger</H2>
      <p>These take a decoded <C>Ledger</C> and, where needed, your secret scalar. Only the key’s owner can compute them.</p>
      <Code
        lang="ts"
        code={`directory(ledger): { handle: string; publicKey: JubjubPoint }[]
myInbox(ledger, sk): { tag: Uint8Array; ephemeral: JubjubPoint }[]  // skips the identity point
admirerCount(ledger, sk): number             // how many, never who
slotsLeft(ledger, sk): number
nextFreeSlot(ledger, sk): number | undefined
alreadySignalled(ledger, sk, target): boolean
isMatched(ledger, sk, them): boolean         // a match id is recorded
isMutual(ledger, sk, them): boolean          // you sealed AND a match is recorded
answerTag(x, sk, s): Uint8Array              // H(2, x, sk·x, s)
canConfirm(ledger, sk, sig: OutgoingSignal): boolean
unanswered(ledger, sk, target): JubjubPoint[]`}
      />
      <p className="doc-note">
        Show “mutual” with <C>isMutual</C>, not <C>isMatched</C>. On v2 they agree. The extra check keeps a forged v1 match from ever showing as mutual
        to someone who never sealed.
      </p>

      <H2>Preparing calls</H2>
      <p>
        Each prepare function returns the private state the witnesses read for the next call. <C>prepareSignal</C> already records the outgoing seal;
        if the transaction fails, keep the previous state.
      </p>
      <Code
        lang="ts"
        code={`prepareSignal(ps, ledger, target: JubjubPoint): CleavePrivateState
prepareRespond(ps, ledger, sig: OutgoingSignal): CleavePrivateState
prepareConfirm(ps, sig: OutgoingSignal): CleavePrivateState
prepareNote(ps, target: JubjubPoint): CleavePrivateState
padIncoming(points: readonly JubjubPoint[]): JubjubPoint[]  // to exactly 4`}
      />
      <Code
        lang="ts"
        title="Seal a half"
        code={`import { directory, prepareSignal } from './src/cleave';

const acme = directory(ledger).find((d) => d.handle === 'acme')!;
const next = prepareSignal(privateState, ledger, acme.publicKey);
// Run the signal circuit with \`next\` as private state, through your
// providers (scripts use call() in src/session.ts; the browser uses Lace).
// On success, keep \`next\`; it remembers the envelope's one-time key.`}
      />

      <H2>Profiles and notes</H2>
      <Code
        lang="ts"
        code={`// src/profile.ts: public, 256 bytes at H(7, pk)
encodeProfile(p: Profile): Uint8Array[]      // 8 cells of 32 bytes
decodeProfile(cells): Profile                // never throws
profileOf(ledger, pk): Profile | undefined
profileProblems(p): string[]                 // byte limits: headline 60, about 140, link 48
profileHref(link): string | undefined        // http(s) links only

// src/note.ts: for the pair, 256 bytes at H(6, s, author)
sealNote(sk, them, note): Promise<Uint8Array[]>    // AES-256-GCM, key from HKDF(s, author)
openNote(sk, other, author, cells): Promise<Note>
pairNotes(ledger, sk, them): Promise<{ mine?: Note; theirs?: Note }>
noteLeft(ledger, sk, them): boolean
noteProblems(n): string[]                    // byte limits: text 160, contact 40; a file alone is enough`}
      />
      <p className="doc-note">
        New notes use format v2, which keeps 160 bytes of text, down from 180, to make room for an attachment’s kind, size and 16-byte ref. Notes
        already on chain in format v1 still open.
      </p>

      <H2>Attachments</H2>
      <p>
        A PDF or Word file that goes with a note. <C>src/file-format.ts</C> holds the plain rules (sizes, types, names) and imports no contract code, so
        the app shell can use it on first paint. <C>src/file.ts</C> seals, opens and stores files, and re-exports it.
      </p>
      <Code
        lang="ts"
        code={`// src/file.ts: sealed for the pair, parked with a file host
toAttachment(name, bytes): Attachment         // checks size and type; throws a sentence a person can act on
sealFile(sk, them, a): Promise<{ blob: Uint8Array; file: FileRef }>  // AES-256-GCM, key from HKDF(s, author)
openFile(sk, other, author, blob, file): Promise<Attachment>         // checks the ref before decrypting
blobRef(blob): Promise<string>                // first 16 bytes of SHA-256, as hex

interface FileHost { put(blob): Promise<string>; get(ref): Promise<Uint8Array | undefined> }
httpFileHost(base, fetchFn?): FileHost        // POST and GET on /api/file; checks the ref it returns
new MemoryFileHost()                          // in memory, same size rule: the Sandbox and the tests

// src/file-format.ts: no contract code
attachmentProblems(bytes): string[]           // empty, over 2 MB, not PDF or .docx, Word macros
sniffKind(bytes): 'pdf' | 'docx' | undefined  // from the bytes, never the name
cleanName(name, kind): string                 // no path or control characters, at most 80 bytes
validBlobLength(n): boolean                   // the size rule the host enforces
describeFile(file): string                    // "PDF · 312 KB"
FILE_ACCEPT                                   // for <input accept>; the bytes are still checked`}
      />
      <Code
        lang="ts"
        title="Send a file with your note, after a match"
        code={`import { httpFileHost, openFile, sealFile, toAttachment } from './src/file';
import { pairNotes, sealNote } from './src/note';

const host = httpFileHost('/api/file');
const a = toAttachment(picked.name, new Uint8Array(await picked.arrayBuffer()));
const { blob, file } = await sealFile(sk, them, a);
await host.put(blob);                          // throws if the host stores anything else
const cells = await sealNote(sk, them, { text, contact, file });
// Run leaveNote with \`cells\`, as for any note.

// Opening their file: the ref comes from their note on chain, never from the host.
const { theirs } = await pairNotes(ledger, sk, them);
const opened = await openFile(sk, them, them, (await host.get(theirs!.file!.ref))!, theirs!.file!);`}
      />
      <p className="doc-note">
        Upload only after a match, right before <C>leaveNote</C>. Before that, the file stays on the device with the draft.
      </p>

      <H2>Conversations</H2>
      <p>
        Messages between a matched pair, off chain. <C>src/chat.ts</C> seals and opens them. <C>src/relay.ts</C> signs, checks and moves the events.
        Both use Web Crypto and <C>@noble/curves</C>, and run in the browser and in Node 24.
      </p>
      <Code
        lang="ts"
        code={`// src/chat.ts: keys from s, AES-256-GCM, padded to 256 bytes
chatKeys(sk, them): Promise<ChatKeys>         // { relayPk, relaySk, mine, theirs }; derive once per pair
sealChat(keys, { seq, at, text, file? }): Promise<NostrEvent>  // throws chatProblems' sentences
openChat(keys, ev): Promise<ChatMessageData | undefined>       // never throws; undefined for anything off
chatProblems(text, file?): string[]           // nothing to send, over 2,000 characters or 6,000 bytes, a bad file ref
chatSize(text): { chars: number; bytes: number }  // for a counter next to the box
nextSeq(msgs): number                         // one more than my highest seq; ignores a jump of over 1,000
orderThread(msgs, known?): { messages; missing: { me: number; them: number } }  // known: highest seq seen before

// src/relay.ts: Nostr events over WebSockets
CHAT_RELAYS                                   // the five public relays
nostrTransport(urls?): ChatTransport          // publish to all, read from all, dedupe by id, page back, reconnect
new MemoryTransport()                         // in memory, same checks: the Sandbox and the tests
verifyEvent(ev): boolean                      // NIP-01 id and BIP-340 signature`}
      />
      <Code
        lang="ts"
        title="Read a thread and send a message, after a match"
        code={`import { CHAT_RELAYS, chatKeys, nextSeq, nostrTransport, openChat, orderThread, sealChat, type ChatMessageData } from './src/chat';

const keys = await chatKeys(sk, them);         // only for a mutual pair: isMutual(ledger, sk, them)
const relays = nostrTransport(CHAT_RELAYS);
const seen: ChatMessageData[] = [];
const stop = relays.subscribe([keys.relayPk], async (ev) => {
  const m = await openChat(keys, ev);          // another pair's event, or a forged one, gives undefined
  if (m) seen.push(m);
});

// Later. The seq is one more than my highest, so it carries on across devices.
const { messages } = orderThread(seen);
const ev = await sealChat(keys, { seq: nextSeq(messages), at: Date.now(), text: 'Thursday works.' });
const accepted = await relays.publish(ev);     // how many relays answered OK; 0 means none has it`}
      />
      <p className="doc-note">
        Subscribe only to the threads of mutual pairs. A file goes with a message as with a note: <C>sealFile</C>, upload it, then pass its{' '}
        <C>FileRef</C> as <C>file</C>.
      </p>

      <H2>Stamps</H2>
      <p>
        A file’s SHA-256, recorded on chain for the pair at <C>H(8, s, author, digest)</C>. <C>src/stamp.ts</C> computes where a stamp lives, checks
        stamps and prepares the <C>stamp</C> call. It uses Web Crypto and runs in the browser and in Node.
      </p>
      <Code
        lang="ts"
        code={`// src/stamp.ts: only the pair can compute an index or check a stamp
fileDigest(bytes): Promise<Uint8Array>        // SHA-256 of the plaintext file, on this device; never posted
stampIndexOf(s, author, digest): Uint8Array   // H(8, s, author, digest); or stampIndexOf(sk, them, author, digest)
isStamped(ledger, sk, them, author, digest): boolean   // author is either member of the pair
pairStamps(ledger, sk, them, digest): { mine: boolean; theirs: boolean }
stampProblem(ledger, sk, them, digest): 'not-matched' | 'already-stamped' | null  // the circuit's checks, before the wallet opens
prepareStamp(ps, them): CleavePrivateState    // like prepareNote: only the target and the key matter
stampArgs(digest): [Uint8Array]               // the circuit's one argument, as a fresh Bytes<32>
hasStampCircuit(): boolean                    // this build of the contract has the circuit
stampLiveOn(contractState): boolean           // the deployed room has a verifier key for 'stamp'
noteCounts(ledger): { notes: number; stamps: number }  // the notes map holds both
isStampHex(cellsHex): boolean                 // a notes value that is the stamp marker
firstBlockWith(readAt, index, from, to): Promise<number | undefined>  // the first block holding index, by binary search`}
      />
      <Code
        lang="ts"
        title="Stamp a file, after a match"
        code={`import { fileDigest, pairStamps, prepareStamp, stampArgs, stampProblem } from './src/stamp';

const digest = await fileDigest(bytes);        // the plaintext file
if (stampProblem(ledger, sk, them, digest) === null) {
  // Run the stamp circuit with prepareStamp(privateState, them) as private
  // state and stampArgs(digest) as its arguments.
}

// Later, either member, from the same file:
const { mine, theirs } = pairStamps(ledger, sk, them, digest);`}
      />
      <p className="doc-note">
        Offer to stamp only when <C>hasStampCircuit()</C> and <C>stampLiveOn(cs)</C> are both true: before the maintenance update, the node refuses the
        call. <C>pairNotes</C> and <C>noteLeft</C> never see a stamp, but code that iterates or counts the notes map should tell the two apart with{' '}
        <C>noteCounts</C> or <C>isStampHex</C>. <C>firstBlockWith</C> reads past states from whoever serves <C>readAt</C>, normally the public indexer.
        Those reads converge on the stamp’s block, so they show the indexer which stamp, and so which match, you are checking. To keep that private,
        date a stamp from your own feed.
      </p>

      <H2>The sync loop</H2>
      <p>
        <C>pendingActions</C> says what a client should do next: confirm any answered seal, and answer new inbox entries for each target it has sealed
        for. Run it on every sync and the match lands no matter who sealed first.
      </p>
      <Code
        lang="ts"
        code={`import { pendingActions, prepareConfirm, prepareRespond } from './src/cleave';

for (const a of pendingActions(ledger, privateState)) {
  if (a.kind === 'confirm') {
    await run('confirm', prepareConfirm(privateState, a.sig));
  } else {
    // a.count new entries addressed to us since we sealed for a.sig.target
    await run('respond', prepareRespond(privateState, ledger, a.sig));
  }
}`}
      />
      <p className="doc-note">
        <C>run</C> stands for your own circuit call. Re-read the ledger after each transaction before preparing the next.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const liveRoom: DocPage = {
  slug: 'live-room',
  title: 'The open room',
  group: 'Operate',
  summary: 'A public demo room on Midnight Preview that anyone with Lace can join. Same contract as a real room, with a public operator key.',
  sections: ['Address', 'Why the operator key is public', 'Cast and seed story', 'Acting as the cast'],
  keywords:
    'open room operator key public admin secret sha256 cast seed room:act watch sync admit status note chat conversation sybil demo midnight builders stamp verify maintenance',
  Body: () => (
    <>
      <H2>Address</H2>
      <Facts
        items={[
          ['Contract', <Hash value={ROOM} />],
          ['Version', ROOM_IS_V1 ? 'v1 (superseded)' : 'v2'],
          ['Network', 'Midnight Preview'],
          ['Deployed', `Block ${room.contract.blockHeight.toLocaleString('en-US')}`],
          ...(STAMP_UPGRADE
            ? ([
                ['Stamp circuit', `Added in place at block ${STAMP_UPGRADE.blockHeight.toLocaleString('en-US')}, with one maintenance transaction`],
              ] as [ReactNode, ReactNode][])
            : []),
          ['Record', <L to={`${REPO}/blob/main/deployments/preview-room.json`}>deployments/preview-room.json</L>],
        ]}
      />
      {ROOM_IS_V1 && (
        <Callout kind="warning" title="v2 room pending">
          The v2 open room is not deployed yet, so the address above is still the v1 room. v1 has bugs that v2 fixes, including a forged one-sided match
          (see the <L to={THREATS}>threat model</L>). Don’t use it for anything real.
        </Callout>
      )}

      <H2>Why the operator key is public</H2>
      <p>
        A real room has an operator who verifies people before admitting them, and keeps the operator secret private. The open room is a demo, so its
        operator secret is published:
      </p>
      <Code lang="text" code={`adminSecret = sha256(utf8("${ROOM_LABEL}"))`} />
      <p>
        That lets the browser admit itself when you press Join. The v1 room used <C>mutual:open-room:v1</C>. The contract is the same one a private room
        uses. Only admission is open.
      </p>
      <Callout kind="warning" title="What a public operator key costs">
        <ul>
          <li>Anyone can admit as many keys as they like, so handles prove nothing about who is behind them.</li>
          <li>The 8-seal limit is per key, so it means little here.</li>
          <li>
            Anyone can make a second key, so here “nobody learns you asked” holds only against a target acting alone (see{' '}
            <L to="/docs/privacy#limits">Limits</L>).
          </li>
          <li>Anyone can fill all 1,024 places. The fix is a redeploy.</li>
        </ul>
      </Callout>

      <H2>Cast and seed story</H2>
      <p>
        The room is called {ROOM_NAME}. {ROOM_IS_V1 ? 'The v2 room will be seeded' : 'It is seeded'} with the same {ROOM_CAST.length} fictional
        builders as the Sandbox, so a fresh visitor sees the same story on chain. Every link is under <C>.example</C>.
      </p>
      <Table head={['Handle', 'Headline']} mono={[0]} rows={ROOM_CAST.map((m) => [`@${m.handle}`, m.profile.headline])} />
      <ul>
        <li>
          {SEED_MATCHES.length} matches:{' '}
          {SEED_MATCHES.map(([a, b]) => `@${a} and @${b}`).join('; ')}. Each pair leaves the other a note.
        </li>
        <li>
          {SEED_ONE_SIDED.length} seals that were never returned. Each person sealed for sees a count, not who:{' '}
          {SEED_ONE_SIDED.map(([a, b]) => `@${a} → @${b}`).join(', ')}.
        </li>
      </ul>
      <Callout title="Why the seed story is public">
        The seeds are in <C>src/room-public.ts</C> on purpose, so you can check what the app shows against what was sealed. One operator holds every
        cast key. For real members, nobody publishes this list, and the chain doesn’t show it.
      </Callout>

      <H2>Acting as the cast</H2>
      <p>
        <C>scripts/room-act.ts</C> plays the other side of a live demo. It needs the cast’s member keys in <C>.env.preview</C>, which is not in the repo.
      </p>
      <Code
        lang="bash"
        code={`npm run room:act -- --as acme --seal alice   # @acme seals a half for @alice
npm run room:act -- --sync acme              # @acme's client runs respond/confirm
npm run room:act -- --watch 10               # every cast client syncs for 10 minutes
npm run room:act -- --admit probe            # self-admit a new handle
npm run room:act -- --as acme --note alice --text 'Hi!' --contact t.me/acme   # after a match
npm run room:act -- --as acme --chat alice --text 'Hi again'   # read the conversation, then send a message
npm run room:act -- --status alice           # admirers and matches as @alice sees them
npm run stamp -- --as acme --for alice --file brief.pdf [--verify]   # after a match: stamp a file on chain, or check who stamped it`}
      />
      <p>
        <C>scripts/stamp.ts</C> needs one of the pair’s own keys, because only the pair can compute where a stamp lives. The file never leaves the
        machine, and its digest is never posted. It checks the room on the indexer first and opens the wallet only when there is something to send.{' '}
        <C>--verify</C> reads the indexer only: no wallet, no proof server, no transaction. It also dates the stamp, which shows the indexer which
        stamp you are checking; <C>--no-date</C> skips that.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const runLocally: DocPage = {
  slug: 'run-locally',
  title: 'Run it locally',
  group: 'Operate',
  summary: 'Compile the contract, run the tests, deploy to Preview, and start the site.',
  sections: ['Prerequisites', 'Compile and test', 'Deploy to Preview', 'Site and app', 'Repository layout'],
  keywords:
    'install compile test vitest simulator property attacks privacy ci deploy preview npm scripts node toolchain docker repository layout dev server vite stamp stamp:upgrade dry-run maintenance key verifier key upgrade',
  Body: () => (
    <>
      <H2>Prerequisites</H2>
      <ul>
        <li>Node 22.12 or later (developed on 24).</li>
        <li>
          Compact toolchain <strong>0.36.1</strong>: <C>compact update 0.36.1</C>.
        </li>
        <li>
          Docker, for <C>midnightntwrk/proof-server:9.0.2</C>.
        </li>
        <li>
          Lace set to <strong>Preview</strong>, with its proof server at <C>http://localhost:6300</C>.
        </li>
      </ul>

      <H2>Compile and test</H2>
      <Code
        lang="bash"
        code={`npm ci
npm run compile        # or compile:fast (no ZK keys) for the tests only
npm test               # ${TEST_COUNT} passing`}
      />
      <p>
        The tests in <C>src/test/</C> run the compiled contract with <C>compact-runtime</C>. They need no proof server, node or indexer.
      </p>
      <Table
        mono={[0]}
        head={['File', 'Covers']}
        rows={[
          ['cleave.sim.test.ts', 'The protocol end to end, and the v1 forged match refused'],
          ['attacks.sim.test.ts', 'One test per assert: who may seal, seal limits, forged answers and confirms, notes, profiles'],
          ['v2-fixes.sim.test.ts', 'The holes our own review found before deploying v2'],
          ['property.sim.test.ts', 'Random rooms: matches are exactly the mutual pairs'],
          ['privacy.sim.test.ts', 'No secret in public state, padding looks real, and the helper limit shown as real'],
          ['sdk.test.ts, codec.test.ts', 'SDK helpers, profile and note encoding'],
          ['file.test.ts', 'Sealed attachments: type and macro checks, padding, the ref check, and the file host’s limits'],
          ['chat.test.ts', 'Conversations: shared keys, every forged or malformed event refused, padding, gaps, and the relay transport'],
          ['chatbook.test.ts', 'The app’s conversation book: unread by arrival, one subscription per pair, removed messages counted as missing'],
          [
            'stamp.sim.test.ts',
            'Stamps: only for a recorded match, only under the caller’s own key, once per file and author; every byte of the digest matters; a stamp never disturbs notes, counters or other pairs; the public transcript holds exactly the match id, the stamp index and the fixed marker',
          ],
          ['stamp-engine.sim.test.ts', 'The app’s stamp flow through the real circuit: who stamped a file, from either seat; refusals; the feed shows a stamp as a stamp, never as a note'],
          ['cheat.sim.test.ts', 'The Try to cheat page: every attack runs through the page’s own code and must end with the exact refusal, with the ledger unchanged; each cited assert must sit at its linked line'],
          ['recovery.sim.test.ts', 'A seal whose one-time key was lost can still match: the key is rebuilt from the member key, and older seals recover through respond'],
          ['explain.test.ts', 'Every wallet, indexer, circuit-file and contract error becomes one plain sentence; after submission it never says nothing was sent'],
          ['guards.test.ts, indexer.test.ts', 'One sync at a time and in-order reads; indexer error handling, including dating a stamp'],
        ]}
      />
      <p>
        CI (<C>.github/workflows/ci.yml</C>) compiles with Compact 0.36.1, then type-checks, runs the tests and type-checks the UI on every push.
      </p>

      <H2>Deploy to Preview</H2>
      <p>The wallet seed and secrets go in <C>.env.preview</C>, which is gitignored.</p>
      <Code
        lang="bash"
        code={`npm run new:deployer      # prints an address for the faucet
npm run fund:preview      # waits for tNIGHT, registers DUST, waits for enough
npm run deploy:preview    # deploy and admit the demo directory
npm run e2e:preview       # real-proof match plus the privacy checks

# The open room (public operator key), seeded to mirror the Sandbox story
npm run room:preview

# Add 'stamp' to a room deployed before it (maintenance key)
npm run stamp:upgrade -- --dry-run   # every check, then what it would do; no transaction
npm run stamp:upgrade                # insert stamp's verifier key, in one maintenance transaction`}
      />
      <p>
        <C>stamp:upgrade</C> adds the <C>stamp</C> circuit in place: same address, members, matches and notes. Before it sends anything, it checks that
        every circuit already on chain has exactly the local verifier key, that <C>stamp</C> has no key yet, and that this machine holds the
        contract’s maintenance key. Run <C>--dry-run</C> first. This is how the live v2 room gained <C>stamp</C>.
      </p>
      <Callout title="Proof on Preview (v1)">
        On v1, the first contract’s end-to-end run passed all 11 checks: one-sided means no match, the admirer count went from 0 to 1, a bystander saw
        nothing, no new ledger value held a member key, the match was visible only to the pair, and a forged <C>confirm</C> failed. A person also matched
        a cast member from a browser through Lace on the v1 open room. All the transactions, with fees, are in <L to={EVIDENCE}>EVIDENCE.md</L>.
      </Callout>

      <H2>Site and app</H2>
      <Code
        lang="bash"
        code={`cd ui && npm install && npm run dev
# http://localhost:5173   /app   /app?mode=live   /docs   /deck`}
      />
      <p>
        The landing page stays small. The app’s Midnight code (WASM ledger, proof provider, Lace) loads only when <C>/app</C> opens. Prover keys are
        served from <C>/zk/&lt;hash&gt;/</C>, a path named after the files themselves, so a browser never mixes keys from two builds.
      </p>

      <H2>Repository layout</H2>
      <Code
        lang="text"
        code={`contract/cleave.compact      the contract (v2)
contract/witnesses.ts        private inputs (browser-safe)
src/cleave.ts                SDK: keys, inbox scan, prepare calls, pendingActions
src/profile.ts, note.ts      public profiles, sealed notes
src/file.ts, file-format.ts  sealed attachments (PDF, .docx)
src/chat.ts, relay.ts        conversations over public Nostr relays
src/stamp.ts                 stamps: a file's SHA-256 recorded for the pair
src/room-public.ts           the open room's label, cast and seed story
src/session.ts, wallet.ts    Preview providers
scripts/                     deployer wallet, funding, deploy, e2e, room, stamp
src/test/                    simulator harness and tests
deployments/                 Preview records (v1 today; no secrets)
ui/src/app/engine/           Sandbox engine and Live engine
ui/                          site, app, docs and deck (Vite + React + Motion)
ui/api/file.ts               the file host at /api/file (private Vercel Blob, 90 days)
THREAT-MODEL.md              attackers, limits, and what we fixed
EVIDENCE.md                  transactions and the commands to check them
BUSINESS.md                  who pays and why`}
      />
    </>
  ),
};

/* ------------------------------------------------------------------ */

const faq: DocPage = {
  slug: 'faq',
  title: 'FAQ',
  group: 'Operate',
  summary: 'Short answers to the questions people ask first, plus the known limits.',
  sections: ['Questions', 'Limits and next steps'],
  keywords:
    'questions limits next steps lose key take back undo how many operator fake match forge three transactions wallet helper attach file resume résumé pdf docx reply conversation messages chat relay stamp record on chain proof deployer maintenance key room what is a room join admit find search filter share profile link qr code event',
  Body: () => (
    <>
      <H2>Questions</H2>
      <H3>What is a room?</H3>
      <p>
        One Cleave contract deployed on Midnight. It holds a directory of up to 1,024 members, each a key, a handle and a public profile, and
        everything they do in it: seals, matches, notes and stamps. The room’s operator decides who joins. Nobody acting alone, the operator included, can see
        who sealed for whom (see <L to={`${THREATS}#l1-a-second-key-or-a-helper-can-test-a-seal`}>a second key or a helper</L> for what two
        together can test). The app’s open room, {ROOM_NAME}, is one room on Preview; see <L to="/docs/live-room">The open room</L>.
      </p>
      <H3>How do people join a room?</H3>
      <p>
        In the open room, anyone can: open the app, choose Live, connect Lace, pick a handle, write a short profile and press Join. That is one Lace
        transaction, and the browser admits its own key, because the open room’s operator key is public. In a closed room the operator checks each
        person and admits their key. An operator console for that, and credential-based joining (such as proof of an email domain), are not built yet.
        In the Sandbox you join at once, inside your own tab.
      </p>
      <H3>How do I find someone?</H3>
      <p>
        On the Room page, search by handle, headline, about line or what they’re open to. Press <Kbd>/</Kbd> to jump to the search, and{' '}
        <C>@jun</C> looks at handles only. The Open to chips narrow the list; pick two and you get people open to either. Searching happens on your
        device and sends nothing. Or open their profile link, <C>cleave-midnight.vercel.app/u/&lt;handle&gt;</C>, which lands on their profile in the
        live room.
      </p>
      <H3>How do I share my profile?</H3>
      <p>
        Your seat › Share my profile has your link, a Copy button, Share where your device has one, and a QR code to show at an event, which Show
        full screen makes big enough to scan across a table. A Sandbox seat shows a preview only, because its link works once you have a seat in the
        live room. The link holds only your public handle, and opening it seals nothing. Share it widely: if only one person has your link, the next seal you get is easy to trace
        to them (see <L to={`${THREATS}#l4-small-rooms-and-timing`}>small rooms and timing</L>).
      </p>
      <H3>Can the person I sealed for find out it was me?</H3>
      <p>
        Not on their own. They can count the envelopes addressed to them. Each envelope uses a one-time key, and the pair nullifier is keyed by your
        secret, so nothing ties an envelope to you. But if they work with someone else who sealed for you, or hold a second key, they can test whether you
        sealed for them. In the open room anyone can make a second key. See <L to="/docs/privacy#limits">Limits</L>.
      </p>
      <H3>Can someone fake a match with me?</H3>
      <p>
        Not in v2. <C>confirm</C> needs your answer to their envelope, and you post it only by sealing for them. v1 had a bug that allowed a forged match.
        The <L to={THREATS}>threat model</L> shows the algebra and the fix.
      </p>
      <H3>What if we both seal at the same time?</H3>
      <p>
        It still matches. Each client runs <C>respond()</C> to answer the other’s envelope, then <C>confirm()</C> records the match. See{' '}
        <L to="/docs/how-it-works#crossing-signals">Crossing signals</L>.
      </p>
      <H3>Can I take a seal back?</H3>
      <p>No. Sealing spends a slot and a pair nullifier on chain. That is why the button is press-and-hold.</p>
      <H3>How many people can I seal for?</H3>
      <p>Eight per key, and each person once.</p>
      <H3 id="can-i-attach-a-resume">Can I attach a résumé?</H3>
      <p>
        Yes. Your note can carry one PDF or Word (<C>.docx</C>) file of up to 2 MB. It stays on your device until you match and send the note. Then it is
        sealed for the two of you and stored with the app’s file host, which can’t read it. Files are kept for 90 days. See{' '}
        <L to="/docs/how-it-works#attachments">Attachments</L>.
      </p>
      <H3>Can we keep talking after the notes?</H3>
      <p>
        Yes. Notes are one each, but after a match the two of you can write to each other in Messages as much as you like. Messages are end-to-end
        encrypted for the pair and travel over public Nostr relays, so they cost no fee and need no wallet approval. See{' '}
        <L to="/docs/how-it-works#conversations">Conversations</L>.
      </p>
      <H3>Can I keep a record of a file on chain?</H3>
      <p>
        Yes, if you want one. After a match, either of you can stamp a file. It records, at a block, that you had a file with that SHA-256 and chose to
        record it for the match. It does not prove the file was sent, received or read. The file and its digest are never posted, and only your match
        can check the stamp. Unlike messages, a stamp is not deniable. See <L to="/docs/how-it-works#stamps">Stamps</L>.
      </p>
      <H3>What does the room operator see?</H3>
      <p>
        The directory and profiles of the members they admitted. They can’t see seals or read notes. They can admit extra keys, and they can’t remove
        anyone.
      </p>
      <H3>What if I lose my key?</H3>
      <p>
        You can no longer read your inbox, confirm a match, or read your notes and conversations, and no one can recover it for you. Your handle stays taken. Use Back up key
        after joining. See <L to="/docs/quickstart#back-up-your-key">Back up your key</L>.
      </p>
      <H3>Why does a match take three transactions?</H3>
      <p>
        If the second seal alone completed the match, the target could simulate its own seal offline and learn who likes them. The separate{' '}
        <C>confirm</C>, which only a sealer can run, closes that leak.
      </p>
      <H3>Do I need a wallet to try it?</H3>
      <p>
        No. The Sandbox runs the compiled contract in your browser. Live mode needs Lace. Press <Kbd>⌘</Kbd> <Kbd>K</Kbd> to search these docs.
      </p>

      <H2>Limits and next steps</H2>
      <ul>
        <li>One-sided interest is hidden from a target acting alone, not from two keys working together. A full fix needs MPC, threshold encryption or a trusted enclave.</li>
        <li>Timing in a quiet room, and links between transactions, can point to a sender. Next: batching, random delays and cover traffic.</li>
        <li>The open room admits anyone. Next: credential-based self-admission, such as proof of an email domain or a signed attestation.</li>
        <li>Keys sit in plain text in browser storage, and there is no key rotation or member removal. Next: a passphrase-protected key store.</li>
        <li>
          <C>transientHash</C> values aren’t guaranteed stable across network upgrades. Moving to <C>persistentHash</C> over field encodings is the
          fix.
        </li>
        <li>A match takes three transactions, about 75 seconds on Preview. The client syncs in the background.</li>
        <li>Conversations have no forward secrecy, and they last only as long as public relays keep them. Next: a ratchet, so a leaked key doesn’t open past messages.</li>
        <li>
          Stamps are permanent only as long as the deployer’s maintenance key isn’t used against them. That key added <C>stamp</C> to the live room, and
          it could add a circuit that erases entries. Next: hand the authority to a multi-key committee, or to no one, once the contract is final.
        </li>
      </ul>
      <p>
        Every limit, with the reason for it, is in the <L to={THREATS}>threat model</L>.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

export const PAGES: DocPage[] = [intro, quickstart, how, privacy, contract, sdk, liveRoom, runLocally, faq];
export const GROUPS: DocPage['group'][] = ['Getting started', 'Protocol', 'Reference', 'Operate'];
export const hrefOf = (p: DocPage) => (p.slug ? `/docs/${p.slug}` : '/docs');
