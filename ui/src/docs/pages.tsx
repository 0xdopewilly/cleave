import type { ReactNode } from 'react';
import { C, Callout, Card, Cards, Code, Facts, H2, H3, Hash, Kbd, L, Step, Steps, Table } from './ui';

// The docs, page by page. Every fact here comes from the repo: README.md,
// contract/mutual.compact, contract/witnesses.ts, src/mutual.ts, the
// deployments/*.json records and the npm scripts.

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

const FIRST = '84310b583f518243f5fe11c5b8c2a9ddc5af4362241264ac61a931f7c982472a';
const ROOM = '55560cdca7997139987bb31067066cefc9eea6dde3bf2b9adbefb512df4b8a90';
const REPO = 'https://github.com/0xdopewilly/cleave';

/* ------------------------------------------------------------------ */

const intro: DocPage = {
  slug: '',
  title: 'Introduction',
  group: 'Getting started',
  summary: 'Cleave is double-blind interest matching on Midnight. You seal half a signal for someone. If they never seal theirs, nobody ever knows.',
  sections: ['The problem', 'What Cleave guarantees', 'Two ways to try it', 'Key facts', 'Where to go next'],
  keywords: 'overview hiring rooms guarantees sandbox live preview contract address licence',
  Body: () => (
    <>
      <p>
        You seal half of a signal for someone. It goes on a public chain, but nobody can read it, including the person it is for. If they never seal
        theirs, nothing ever happens. If they do, the two halves fit, and only the two of you can tell.
      </p>

      <H2>The problem</H2>
      <p>
        In some rooms, asking first costs something. If you tell a company you are open to leaving, your current employer might hear about it. If you
        ask someone to co-found with you and they say no, things are awkward. So people often say nothing, and good matches never happen.
      </p>
      <p>
        The flagship room is <strong>hiring</strong>. You can tell three companies you are open, and your boss can never find out you looked. The same
        protocol works for co-founders, acquisitions (“would you sell?”), investors, and old colleagues who might want to work together again.
      </p>

      <H2>What Cleave guarantees</H2>
      <ul>
        <li>
          <strong>One-sided interest is never revealed</strong> to anyone, including the person it was for.
        </li>
        <li>
          <strong>The target learns a count, never who.</strong> A member can see that some members sealed for them, not which ones.
        </li>
        <li>
          <strong>A match is visible only to the pair.</strong> Everyone else sees that a match happened, not between whom.
        </li>
        <li>
          <strong>Members act anonymously.</strong> Each move proves “some admitted member did this” without saying which.
        </li>
        <li>
          <strong>Fishing is rate-limited.</strong> Each member has 8 signals, and can seal for the same person only once.
        </li>
      </ul>

      <H2>Two ways to try it</H2>
      <Table
        head={['Mode', 'What runs', 'You need']}
        rows={[
          [
            <strong>Sandbox</strong>,
            'The compiled contract, in your browser tab, through compact-runtime. Same circuits and asserts, no proofs and no chain.',
            'Nothing. Open the app.',
          ],
          [
            <strong>Live</strong>,
            'The open room on Midnight Preview. Every move is a real zero-knowledge proof and a real transaction.',
            'Lace on Preview, tDUST, and a proof server on localhost:6300.',
          ],
        ]}
      />

      <H2>Key facts</H2>
      <Facts
        items={[
          ['Network', 'Midnight Preview'],
          ['First contract', <Hash value={FIRST} />],
          ['Open room', <Hash value={ROOM} />],
          ['Compact', 'Language 0.28, toolchain 0.36.1, ledger 9'],
          ['Proof server', 'midnightntwrk/proof-server:9.0.2'],
          ['Tests', '10 simulator tests, all passing'],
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
          What each seat can see, and what Cleave does not hide.
        </Card>
        <Card to="/docs/contract" title="Contract reference">
          Ledger, witnesses, circuits, domain tags and errors.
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
  keywords: 'lace wallet faucet tnight tdust dust proof server docker localhost 6300 join handle seal hold record confirm backup key room:act',
  Body: () => (
    <>
      <H2>Sandbox</H2>
      <p>
        The Sandbox deploys the compiled contract inside your tab with <C>compact-runtime</C>. The circuits and asserts are the ones that run on
        Midnight. There are no proofs and no chain, and every seat’s device lives in the same tab, so you can play both sides.
      </p>
      <Steps>
        <Step title={<>Open <L to="/app">the app</L></>}>The room is ready in a few seconds. You start as one seat in a seeded room.</Step>
        <Step title="Pick someone from the directory">Press Seal next to their handle.</Step>
        <Step title="Hold to seal">Sealing is press-and-hold because it can’t be undone. Your half goes into the ledger feed.</Step>
        <Step title="Switch seats and seal back">Act as the other member and seal for the first. The halves fit and both seats see the match.</Step>
      </Steps>
      <Callout title="Show chain">Turn on Show chain to see any screen the way the ledger sees it: no names, only tags, nullifiers and points.</Callout>

      <H2>Live on Preview</H2>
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
          <p>Lace proves through a local proof server. Start one with Docker:</p>
          <Code
            lang="bash"
            code={`docker run -d --name proof-server -p 127.0.0.1:6300:6300 \\
  -v midnight-zk-params:/var/cache/midnight/zk-params \\
  midnightntwrk/proof-server:9.0.2
curl -s localhost:6300/version   # 9.0.2`}
          />
          <p>
            In Lace, set Settings › Midnight › Proof server to <C>Local (http://localhost:6300)</C>.
          </p>
        </Step>
        <Step title={<>Open <L to="/app?mode=live">/app?mode=live</L> and connect</>}>Press Connect Lace and approve the popup.</Step>
        <Step title="Join the room">
          Pick a handle (2–24 characters: a–z, 0–9, <C>_ . -</C>) and press Join. This is one transaction, about 25 seconds.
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
        and approve. That runs <C>confirm</C>, the match is recorded, and both of you can see it.
      </p>

      <H2>Back up your key</H2>
      <p>
        After you join, press <strong>Back up key</strong>. It downloads <C>cleave-key-&lt;handle&gt;.json</C> with the room address, your handle, your secret
        scalar and the signals you sent. The key lives in this browser’s local storage. Without it you can’t recognise your inbox or confirm a match.
      </p>
      <Callout kind="warning">Treat the backup like a password. Anyone with it can act as you in the room.</Callout>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const how: DocPage = {
  slug: 'how-it-works',
  title: 'How it works',
  group: 'Protocol',
  summary: 'Three moves: seal, silence, match. The target learns how many people signalled them, never who.',
  sections: ['Keys and membership', 'Seal', 'Silence', 'Match', 'Crossing signals', 'Why the obvious design fails', 'Rate limits'],
  keywords: 'jubjub keys merkle membership envelope stealth inbox tag nullifier slot pair respond confirm match crossing diffie-hellman dh leak rate limit',
  Body: () => (
    <>
      <H2>Keys and membership</H2>
      <p>
        Every member has a Jubjub secret scalar <C>sk</C> and a public key <C>pk = sk·G</C>. A room’s operator admits members with{' '}
        <C>admit(handle, pk)</C>, which adds the key to a public directory and to a Merkle tree of members. Every later move proves membership against
        the tree’s root, which shows that some admitted member acted without showing which one.
      </p>
      <p>
        Two members A and B share a point that only they can compute: <C>s = skA·pkB = skB·pkA</C>.
      </p>

      <div className="doc-flow">
        <div>
          <span className="label">A seals for B</span>
          <p>Picks a one-time <C>e</C>. Posts the envelope <C>E = e·G</C> under the tag <C>H(1, e·pkB)</C>. Spends a slot nullifier and a pair nullifier.</p>
        </div>
        <div>
          <span className="label">B, any time later</span>
          <p>Scans the inbox with <C>skB</C>: “2 entries are for me”, not who. If B seals for A, B also answers every entry addressed to B.</p>
        </div>
        <div>
          <span className="label">A’s client, on sync</span>
          <p>Sees B’s answer for the pair, proves it authored <C>E</C> for B, and records the match id <C>H(5, s)</C>.</p>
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
        <C>H(1, skB·E)</C>. In the same transaction it answers up to 4 entries in the sender’s own inbox (see <L to="#match">Match</L>).
      </p>

      <H2>Silence</H2>
      <p>
        B’s client scans the inbox with B’s secret key and counts the entries addressed to B. That count is all B learns. If B never seals back, that is
        the end of it, forever. Nothing on the ledger can be computed without a member’s secret scalar or an envelope’s one-time scalar.
      </p>

      <H2>Match</H2>
      <p>
        When B seals for A, B also answers every envelope addressed to B with <C>H(2, skB·X, s)</C>, where <C>X</C> is the envelope point and{' '}
        <C>s</C> is the point B shares with A. An answer means something only to the one member who shares <C>s</C>.
      </p>
      <p>
        A’s client sees that answer on its next sync and runs <C>confirm()</C>. The circuit proves A authored the envelope for B (it knows an <C>e</C>{' '}
        with <C>H(1, e·pkB)</C> in the inbox) and that B answered it: <C>H(2, e·pkB, s)</C> is in the responses set. That only holds if B sealed for A.
        It then records <C>H(5, s)</C>. Both members, and only they, can recognise that id.
      </p>
      <Callout title="Three transactions per match">
        A match takes A’s seal, B’s seal and A’s confirm, about 75 seconds on Preview. Clients run <C>pendingActions()</C> on every sync, so the match
        lands no matter who sealed first.
      </Callout>

      <H2>Crossing signals</H2>
      <p>
        If B seals first and A seals later, A’s <C>signal()</C> answers B’s waiting envelope in the same transaction. If both seal before either sees the
        other’s envelope, each client later runs <C>respond()</C>, which proves authorship of its earlier envelope and posts the missing answers. Then{' '}
        <C>confirm()</C> succeeds for whichever side syncs first.
      </p>
      <p>
        Each call answers exactly 4 entries. Unused slots are padded with random points, which look the same as real envelopes, so the answers don’t
        reveal how many entries were real.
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
          ['8 signals per member', 'Slot nullifier H(3, sk, slot), slot < 8', 'Stops a member from sealing for everyone to fish for matches.'],
          ['One signal per pair', 'Pair nullifier H(4, sk, target)', 'Stops double sealing. The target can’t compute it.'],
          ['1,024 members per room', 'memberCount < 1024 in admit', 'The member tree has depth 10.'],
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
  summary: 'What each seat can see: you, the person you sealed for, the chain, and everyone else.',
  sections: ['What each seat can see', 'What Cleave does not hide', 'Timing', 'What leaves your device'],
  keywords: 'who sees what chain target bystander operator timing correlation leak hidden witness private state',
  Body: () => (
    <>
      <H2>What each seat can see</H2>
      <Table
        head={['', 'You', 'Them (the target)', 'The chain', 'Everyone else']}
        rows={[
          ['You sealed for @acme', 'Yes', '“Someone did”, plus a count', 'An envelope point and tag', '“A member did something”'],
          ['Who sealed for you', 'A count only', '—', 'Unlinkable tags', '—'],
          ['You and @acme both sealed', '✓ @acme', '✓ you', 'A match id', '“A match happened”'],
          ['Interest that was never returned', 'Only you', <strong>Never</strong>, <strong>Never</strong>, <strong>Never</strong>],
          ['Which member acted', 'You', 'Unknown', 'A membership proof', 'Unknown'],
          ['Your membership', 'Yes', 'Your handle is in the directory', 'Directory entry and tree leaf', 'Your handle is in the directory'],
        ]}
      />

      <H2>What Cleave does not hide</H2>
      <ul>
        <li>
          <strong>Which circuit ran</strong> (<C>admit</C>, <C>signal</C>, <C>respond</C> or <C>confirm</C>) and when.
        </li>
        <li>
          <strong>Directory handles.</strong> They are public by design, so members have someone to pick.
        </li>
        <li>
          <strong>The number of envelopes addressed to a member</strong>, which only that member can compute.
        </li>
        <li>
          <strong>The operator’s view.</strong> The operator admits members and so sees the directory. They see nothing else.
        </li>
      </ul>

      <H2>Timing</H2>
      <p>
        Timing correlation is possible: “an envelope appeared, then a respond followed.” The interface only shows aggregate counters refreshed on an
        interval, never single events, so the site itself can’t be used to time someone’s move. Anyone reading the chain directly still sees when each
        transaction landed.
      </p>
      <Callout title="Why pair nullifiers are keyed by the sender">
        An earlier version used <C>H(4, s, me)</C>. The target knows <C>s</C> for every member, so it could test which members had sealed for it. The
        current <C>H(4, sk, target)</C> uses the sender’s secret scalar, which the target never has.
      </Callout>

      <H2>What leaves your device</H2>
      <Table
        head={['Value', 'Where it lives']}
        rows={[
          ['Secret scalar sk', 'Your device only (witness secretKey)'],
          ['Who you sealed for, and each envelope’s one-time e', 'Your device only (private state outgoing)'],
          ['Slot number, incoming entries', 'Your device only (witnesses slot, incoming)'],
          ['Inbox tag and envelope point', 'Public ledger (inbox)'],
          ['Slot and pair nullifiers', 'Public ledger (spent)'],
          ['Answers H(2, …)', 'Public ledger (responses)'],
          ['Match id H(5, s)', 'Public ledger (matches)'],
        ]}
      />
      <p>
        The README’s end-to-end run on Preview checked this directly: none of the 9 new ledger values after a signal contained a member key.
      </p>
    </>
  ),
};

/* ------------------------------------------------------------------ */

const contract: DocPage = {
  slug: 'contract',
  title: 'Contract reference',
  group: 'Reference',
  summary: 'contract/mutual.compact: ledger, witnesses, circuits, hashing, and every assert message.',
  sections: ['Ledger', 'Witnesses', 'Circuits', 'Domain tags', 'Hashing', 'Errors', 'The signal circuit'],
  keywords: 'compact ledger witnesses circuits admit signal respond confirm domain tags hashing transientHash persistentHash nullifier merkle tree admin sealed errors assert prover key proving time',
  Body: () => (
    <>
      <p>
        The contract is <L to={`${REPO}/blob/main/contract/mutual.compact`}>contract/mutual.compact</L>, written for Compact language 0.28 (toolchain
        0.36.1, ledger 9). It keeps its working name, <C>mutual</C>, because its domain tags are fixed on chain.
      </p>

      <H2>Ledger</H2>
      <Table
        mono={[0, 1]}
        head={['Field', 'Type', 'Holds']}
        rows={[
          ['admin', 'sealed Bytes<32>', 'The operator key, persistentHash("mutual:admin", secret). Set once in the constructor.'],
          ['members', 'MerkleTree<10, JubjubPoint>', 'Admitted member keys. Proofs against its root hide which member acts.'],
          ['directory', 'Map<Bytes<32>, JubjubPoint>', 'Public handle → public key.'],
          ['memberCount', 'Counter', 'Members admitted (at most 1,024).'],
          ['inbox', 'Map<Bytes<32>, JubjubPoint>', 'Inbox tag → envelope point E.'],
          ['spent', 'Set<Bytes<32>>', 'Slot and pair nullifiers.'],
          ['responses', 'Set<Bytes<32>>', 'Answers H(2, sk·X, s).'],
          ['matches', 'Set<Bytes<32>>', 'Match ids H(5, s).'],
          ['signalCount', 'Counter', 'Signals sealed.'],
          ['matchCount', 'Counter', 'Matches recorded.'],
        ]}
      />

      <H2>Witnesses</H2>
      <p>
        Private inputs, implemented in <C>contract/witnesses.ts</C>. They read the member’s private state, which never leaves the device. The SDK fills{' '}
        <C>call</C> before each circuit call.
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
        code={`export interface MutualPrivateState {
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
        mono={[0, 1, 2, 3, 4]}
        head={['Circuit', 'k', 'Prover key', 'Proving', 'Inclusion']}
        rows={[
          ['admit', '13', '12.3 MB', '2.7–3.2 s', '~24 s'],
          ['signal', '14', '24.7 MB', '5.6–6.5 s', '~24–27 s'],
          ['respond', '13', '12.3 MB', '—', '—'],
          ['confirm', '13', '12.3 MB', '3.2 s', '~24 s'],
        ]}
      />
      <p className="doc-note">Proving times are from the proof server on 4 vCPUs. Inclusion is time to a block on Preview.</p>
      <H3>admit(handle, pk)</H3>
      <p>Operator only. Checks the admin key, that the handle is free and that the room has room, then adds the key to the directory and the tree.</p>
      <H3>signal()</H3>
      <p>
        Seals a half for <C>target()</C>. Proves membership of both sides, spends a slot nullifier and a pair nullifier, posts the envelope, and answers
        up to 4 incoming entries.
      </p>
      <H3>respond()</H3>
      <p>Answers entries that arrived after the caller sealed for <C>target()</C>. The caller must prove it authored that earlier envelope.</p>
      <H3>confirm()</H3>
      <p>
        Proves the caller authored the envelope for <C>target()</C> and that the target answered it, then records <C>H(5, s)</C> and increments{' '}
        <C>matchCount</C>.
      </p>
      <p>
        The contract also exports pure circuits used off-chain through <C>pureCircuits</C>: <C>adminKey</C>, <C>publicKey</C>, <C>dh</C>, <C>h1</C>,{' '}
        <C>h2</C>, <C>inboxTag</C>, <C>responseTag</C>, <C>slotNullifier</C>, <C>pairNullifier</C> and <C>matchId</C>.
      </p>

      <H2>Domain tags</H2>
      <Table
        mono={[0, 1]}
        head={['Tag', 'Value', 'Meaning']}
        rows={[
          ['1', 'H(1, e·pkB)', 'Inbox tag. B finds it as H(1, skB·E).'],
          ['2', 'H(2, sk·X, s)', 'Answer to entry X, meaningful only to the pair that shares s.'],
          ['3', 'H(3, sk, slot)', 'Slot nullifier, one of 8 per member.'],
          ['4', 'H(4, sk, target)', 'Pair nullifier, keyed by the sender’s secret.'],
          ['5', 'H(5, s)', 'Match id. Symmetric, so both members compute it.'],
        ]}
      />

      <H2>Hashing</H2>
      <p>
        Hashes use <C>transientHash</C> over <C>Field</C> vectors, then <C>upgradeFromTransient</C> to <C>Bytes&lt;32&gt;</C>. The proving backend
        can’t hash a <C>JubjubPoint</C> directly, so points are hashed by their affine coordinates (<C>jubjubPointX</C>, <C>jubjubPointY</C>) and
        scalars are cast to <C>Field</C>. Every hash starts with its domain tag.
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
          ['Directory is full', 'admit', '1,024 members already.'],
          ['Path is not for this key', 'all but admit', 'The Merkle path’s leaf is a different key.'],
          ['Not a member', 'all but admit', 'The path’s root is not a root of the member tree.'],
          ['You can’t signal yourself', 'signal', 'Target equals the sender.'],
          ['No signal slots left', 'signal', 'Slot index is 8 or more.'],
          ['Signal slot already used', 'signal', 'That slot nullifier is spent.'],
          ['You already signalled them', 'signal', 'The pair nullifier is spent.'],
          ['Reused ephemeral', 'signal', 'That inbox tag already exists.'],
          ['No such signal', 'respond, confirm', 'The caller did not author an envelope for this target.'],
          ['Not mutual (yet)', 'confirm', 'The target has not answered.'],
          ['Already matched', 'confirm', 'The match id is already recorded.'],
        ]}
      />

      <H2>The signal circuit</H2>
      <Code
        lang="compact"
        title="contract/mutual.compact"
        code={`export circuit signal(): [] {
  const sk = secretKey();
  const me = publicKey(sk);
  requireMember(me);
  const t = target();
  requireMember(t);
  assert(disclose(t != me), "You can't signal yourself");

  // Rate limit: one of SLOTS signals per member.
  const i = slot();
  assert(disclose(i < 8), "No signal slots left");
  const nSlot = disclose(slotNullifier(sk, i as Field));
  assert(!spent.member(nSlot), "Signal slot already used");
  spent.insert(nSlot);

  // One signal per (sender, target) pair.
  const s = dh(t, sk);
  const nPair = disclose(pairNullifier(sk, t));
  assert(!spent.member(nPair), "You already signalled them");
  spent.insert(nPair);

  // The inbox entry, which only the target can find.
  const e = ephemeral();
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
  summary: 'src/mutual.ts: keys, inbox scanning, and the private state each circuit call needs. Browser-safe, no node:* imports.',
  sections: ['Constants', 'Keys and handles', 'Reading the ledger', 'Preparing calls', 'The sync loop'],
  keywords: 'typescript api functions newIdentity myInbox admirerCount slotsLeft alreadySignalled isMatched canConfirm prepareSignal prepareRespond prepareConfirm pendingActions padIncoming unanswered handleBytes',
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
          ['SLOTS', '8', 'Signals per member. Must match i < 8 in the contract.'],
          ['INCOMING', '4', 'Entries answered per call. Must match Vector<4>.'],
          ['JUBJUB_ORDER', '0x0e7db4ea…6f72cb7n', 'Order of the Jubjub prime-order subgroup.'],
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
myInbox(ledger, sk): { tag: Uint8Array; ephemeral: JubjubPoint }[]
admirerCount(ledger, sk): number             // how many, never who
slotsLeft(ledger, sk): number
nextFreeSlot(ledger, sk): number | undefined
alreadySignalled(ledger, sk, target): boolean
isMatched(ledger, sk, them): boolean
canConfirm(ledger, sk, sig: OutgoingSignal): boolean
unanswered(ledger, sk, target): JubjubPoint[]`}
      />

      <H2>Preparing calls</H2>
      <p>
        Each prepare function returns the private state the witnesses read for the next call. <C>prepareSignal</C> already records the outgoing signal;
        if the transaction fails, keep the previous state.
      </p>
      <Code
        lang="ts"
        code={`prepareSignal(ps, ledger, target: JubjubPoint): MutualPrivateState
prepareRespond(ps, ledger, sig: OutgoingSignal): MutualPrivateState
prepareConfirm(ps, sig: OutgoingSignal): MutualPrivateState
padIncoming(points: readonly JubjubPoint[]): JubjubPoint[]  // to exactly 4`}
      />
      <Code
        lang="ts"
        title="Seal a half"
        code={`import { directory, prepareSignal } from './src/mutual';

const acme = directory(ledger).find((d) => d.handle === 'acme')!;
const next = prepareSignal(privateState, ledger, acme.publicKey);
// Run the signal circuit with \`next\` as private state, through your
// providers (scripts use call() in src/session.ts; the browser uses Lace).
// On success, keep \`next\`; it remembers the envelope's one-time key.`}
      />

      <H2>The sync loop</H2>
      <p>
        <C>pendingActions</C> says what a client should do next: confirm any answered signal, and answer new inbox entries for each target it has sealed
        for. Run it on every sync and the match lands no matter who sealed first.
      </p>
      <Code
        lang="ts"
        code={`import { pendingActions, prepareConfirm, prepareRespond } from './src/mutual';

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

const CAST: [string, string, string][] = [
  ['alice', 'Staff engineer', 'Initech'],
  ['acme', 'Hiring · platform team', 'Acme Robotics'],
  ['globex', 'Hiring · infrastructure', 'Globex'],
  ['umbra', 'Founding engineer search', 'Umbra Labs'],
  ['hooli', 'Hiring · payments', 'Hooli'],
  ['bob', 'Engineering manager', 'Pied Piper'],
  ['carol', 'Product designer', 'Initech'],
];

const liveRoom: DocPage = {
  slug: 'live-room',
  title: 'The open room',
  group: 'Operate',
  summary: 'A public demo room on Midnight Preview that anyone with Lace can join. Same contract as a real room, with a public operator key.',
  sections: ['Address', 'Why the operator key is public', 'Cast and seed story', 'Acting as the cast'],
  keywords: 'open room operator key public admin secret sha256 cast alice acme globex umbra hooli bob carol seed room:act watch sync admit status',
  Body: () => (
    <>
      <H2>Address</H2>
      <Facts
        items={[
          ['Contract', <Hash value={ROOM} />],
          ['Network', 'Midnight Preview'],
          ['Deployed', 'Block 277,601'],
          ['Record', <L to={`${REPO}/blob/main/deployments/preview-room.json`}>deployments/preview-room.json</L>],
        ]}
      />

      <H2>Why the operator key is public</H2>
      <p>
        A real room has an operator who verifies people before admitting them, and keeps the operator secret private. The open room is a demo, so its
        operator secret is published:
      </p>
      <Code lang="text" code={`adminSecret = sha256(utf8("mutual:open-room:v1"))`} />
      <p>
        That lets the browser admit itself when you press Join. The contract is the same one a private room uses. Only admission is open; every other
        guarantee holds.
      </p>
      <Callout kind="warning">
        Because anyone can join, handles in the open room prove nothing about who is behind them. Don’t treat it as a real directory.
      </Callout>

      <H2>Cast and seed story</H2>
      <p>The room is seeded to mirror the Sandbox, so a fresh visitor sees the same story on chain.</p>
      <Table head={['Handle', 'Role', 'Org']} mono={[0]} rows={CAST.map(([h, r, o]) => [`@${h}`, r, o])} />
      <ul>
        <li>@globex and @acme each sealed for @alice. @alice sees a count of 2, not who.</li>
        <li>@bob and @carol sealed for each other, and @bob confirmed. That is the room’s one match.</li>
        <li>@hooli sealed for @carol, which was never returned.</li>
      </ul>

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
npm run room:act -- --status alice           # admirers and matches as @alice sees them`}
      />
    </>
  ),
};

/* ------------------------------------------------------------------ */

const runLocally: DocPage = {
  slug: 'run-locally',
  title: 'Run it locally',
  group: 'Operate',
  summary: 'Compile the contract, run the simulator tests, deploy to Preview, and start the site.',
  sections: ['Prerequisites', 'Compile and test', 'Deploy to Preview', 'Site and app', 'Repository layout'],
  keywords: 'install compile test vitest simulator deploy preview npm scripts node toolchain docker repository layout dev server vite',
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
        code={`npm install
npm run compile        # or compile:fast (no ZK keys) for the simulator only
npm test               # 10 passing`}
      />
      <p>
        The 10 tests in <C>src/test/mutual.sim.test.ts</C> run the compiled contract with <C>compact-runtime</C>. They need no proof server, node or
        indexer. They cover admin gating, non-member and self signals, what a one-sided signal leaks, match visibility, crossing signals, wrong-pair
        answers, duplicate pairs, the 8-slot limit, and unlinkability of one member’s signals.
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
npm run room:preview`}
      />
      <Callout title="Proof on Preview">
        The first contract’s end-to-end run passed all 11 checks: one-sided means no match, the admirer count went from 0 to 1, a bystander saw
        nothing, no new ledger value held a member key, the match was visible only to the pair, and a forged <C>confirm</C> failed with{' '}
        <C>No such signal</C>.
      </Callout>

      <H2>Site and app</H2>
      <Code
        lang="bash"
        code={`cd ui && npm install && npm run dev
# http://localhost:5173   /app   /app?mode=live   /docs   /deck`}
      />
      <p>
        The landing page stays small. The app’s Midnight code (WASM ledger, proof provider, Lace) loads only when <C>/app</C> opens. Prover keys are
        served from <C>/zk/</C>.
      </p>

      <H2>Repository layout</H2>
      <Code
        lang="text"
        code={`contract/mutual.compact      the contract
contract/witnesses.ts        private inputs (browser-safe)
src/mutual.ts                SDK: keys, inbox scan, prepare calls, pendingActions
src/session.ts, wallet.ts    Preview providers
scripts/                     deployer wallet, funding, deploy, e2e, room
src/test/                    simulator harness and tests
deployments/preview.json     first contract and its e2e record
deployments/preview-room.json  the open room, cast and seed transactions
ui/src/app/engine/           Sandbox engine and Live engine
ui/                          site, app, docs and deck (Vite + React + Motion)`}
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
  keywords: 'questions limits next steps lose key take back undo how many operator three transactions wallet',
  Body: () => (
    <>
      <H2>Questions</H2>
      <H3>Can the person I sealed for find out it was me?</H3>
      <p>
        Not unless they seal for you too. They can count the envelopes addressed to them. Each envelope uses a one-time key, and the pair nullifier is
        keyed by your secret, so nothing ties an envelope to you.
      </p>
      <H3>What if we both seal at the same time?</H3>
      <p>
        It still matches. Each client runs <C>respond()</C> to answer the other’s envelope, then <C>confirm()</C> records the match. See{' '}
        <L to="/docs/how-it-works#crossing-signals">Crossing signals</L>.
      </p>
      <H3>Can I take a seal back?</H3>
      <p>No. Sealing spends a slot and a pair nullifier on chain. That is why the button is press-and-hold.</p>
      <H3>How many people can I seal for?</H3>
      <p>Eight per room, and each person once.</p>
      <H3>What does the room operator see?</H3>
      <p>The directory of handles they admitted. Nothing about who sealed for whom.</p>
      <H3>What if I lose my key?</H3>
      <p>
        You can no longer read your inbox or confirm a match, and no one can recover it for you. Use Back up key after joining. See{' '}
        <L to="/docs/quickstart#back-up-your-key">Back up your key</L>.
      </p>
      <H3>Why does a match take three transactions?</H3>
      <p>
        If the second seal alone completed the match, the target could simulate its own seal offline and learn who likes them. The separate{' '}
        <C>confirm</C>, which only the original sender can run, closes that leak.
      </p>
      <H3>Do I need a wallet to try it?</H3>
      <p>
        No. The Sandbox runs the compiled contract in your browser. Live mode needs Lace. Press <Kbd>⌘</Kbd> <Kbd>K</Kbd> to search these docs.
      </p>

      <H2>Limits and next steps</H2>
      <ul>
        <li>
          <C>transientHash</C> values aren’t guaranteed stable across network upgrades. Moving to <C>persistentHash</C> over field encodings is the
          fix.
        </li>
        <li>Admission trusts the room operator. Next: credential-based self-admission, such as proof of an email domain or a signed attestation.</li>
        <li>A match takes three transactions, about 75 seconds on Preview. The client syncs in the background.</li>
        <li>Next: an encrypted contact exchange after a match, opened with the shared point <C>s</C>.</li>
      </ul>
    </>
  ),
};

/* ------------------------------------------------------------------ */

export const PAGES: DocPage[] = [intro, quickstart, how, privacy, contract, sdk, liveRoom, runLocally, faq];
export const GROUPS: DocPage['group'][] = ['Getting started', 'Protocol', 'Reference', 'Operate'];
export const hrefOf = (p: DocPage) => (p.slug ? `/docs/${p.slug}` : '/docs');
