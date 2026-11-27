// Acts as a cast member in the open room, which is useful for the demo video:
// the browser plays one side and this script plays the other.
//   npm run room:act -- --as acme --seal alice        # acme seals a half for @alice
//   npm run room:act -- --sync acme                   # acme's client runs respond/confirm
//   npm run room:act -- --watch 10                    # every cast client syncs for 10 minutes
//   npm run room:act -- --admit probe [--headline 'x'] # self-admit a new handle (fresh key in .env.preview)
//   npm run room:act -- --as acme --note dopewilly --text 'Hi!' --contact t.me/acme  # after a match: acme's note
//       [--file brief.pdf]                            # ...with a sealed PDF or .docx attached
//   npm run room:act -- --as acme --read dopewilly    # after a match: open dopewilly's note, and its file, as acme
//       [--save out.pdf]                              # ...and keep the opened file
//   npm run room:act -- --as acme --chat dopewilly    # after a match: read the whole conversation from the Nostr relays
//       [--text 'Hi again'] [--file brief.pdf]        # ...then send one message, with a sealed file if given
//   (--host <url> picks the file host; the default is the live site's /api/file)
//   npm run room:act -- --status alice                # admirers / matches as alice sees them
// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { call, logger, openSession, readLedger } from '../src/session.js';
import { hexPoint } from '../src/deployments.js';
import { admirerCount, alreadySignalled, directory, handleBytes, isMutual, prepareNote, prepareSignal, publicKey, samePoint } from '../src/cleave.js';
import { encodeProfile } from '../src/profile.js';
import { CHAT_RELAYS, chatKeys, chatProblems, nextSeq, nostrTransport, openChat, orderThread, sealChat, type ChatMessageData } from '../src/chat.js';
import { describeFile, httpFileHost, openFile, sealFile, toAttachment, type FileRef } from '../src/file.js';
import { noteLeft, noteProblems, pairNotes, sealNote, type Note } from '../src/note.js';
import { ROOM_CAST, roomAdminSecret } from '../src/room-public.js';
import { hasRoomMemberKey, memberState, readRoom, rememberOutgoing, roomMemberKey, syncMember, writeRoom } from '../src/room.js';

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};
const fileHost = () => httpFileHost(opt('host') ?? process.env.CLEAVE_FILE_HOST ?? 'https://cleave-midnight.vercel.app/api/file');

const s = await openSession();
try {
  const r = readRoom(s.config.networkId);
  const address = r.contract?.address;
  if (!address) throw new Error('No room in deployments/preview-room.json; run npm run room:preview first.');
  const keyed = () => [...ROOM_CAST.map((m) => m.handle), ...r.members.map((m) => m.handle)].filter((h, i, a) => a.indexOf(h) === i && hasRoomMemberKey(h));

  const admit = opt('admit');
  if (admit) {
    const l = await readLedger(s, address);
    if (l.directory.member(handleBytes(admit))) logger.info(`@${admit} is already in the room.`);
    else {
      const pk = publicKey(roomMemberKey(admit));
      const profile = { headline: opt('headline') ?? 'Member', about: '', link: '', openTo: ['talk' as const] };
      const rec = await call(s, address, 'admin', 'admit', { adminSecret: await roomAdminSecret(), outgoing: [] }, [handleBytes(admit), pk, encodeProfile(profile)]);
      r.members.push({ handle: admit, profile, publicKey: hexPoint(pk), admitTx: rec.txHash });
      r.acts.push({ ...rec, note: `act: admit @${admit}` });
      writeRoom(r);
    }
  }

  const as = opt('as');
  const sealFor = opt('seal');
  if (as && sealFor) {
    const l = await readLedger(s, address);
    const entry = directory(l).find((d) => d.handle === sealFor);
    if (!entry) throw new Error(`@${sealFor} is not in the room's directory.`);
    const ps = memberState(address, as);
    if (alreadySignalled(l, ps.secretKey!, entry.publicKey)) logger.info(`@${as} already sealed for @${sealFor}.`);
    else {
      const prepared = prepareSignal(ps, l, entry.publicKey);
      const rec = await call(s, address, as, 'signal', prepared);
      rememberOutgoing(address, as, prepared.outgoing);
      r.acts.push({ ...rec, note: `act: @${as} seals for @${sealFor}` });
      writeRoom(r);
    }
    r.acts.push(...(await syncMember(s, address, as, 'act sync')));
    writeRoom(r);
  }

  const noteFor = opt('note');
  if (as && noteFor) {
    const l = await readLedger(s, address);
    const entry = directory(l).find((d) => d.handle === noteFor);
    if (!entry) throw new Error(`@${noteFor} is not in the room's directory.`);
    const ps = memberState(address, as);
    if (!isMutual(l, ps.secretKey!, entry.publicKey)) throw new Error(`@${as} and @${noteFor} are not matched.`);
    if (noteLeft(l, ps.secretKey!, entry.publicKey)) logger.info(`@${as} already left a note for @${noteFor}.`);
    else {
      const note: Note = { text: opt('text') ?? '', contact: opt('contact') ?? '' };
      const path = opt('file');
      if (path) {
        // Same steps as the app: check the file, seal it for this pair, upload it, put its ref in the note.
        const { blob, file } = await sealFile(ps.secretKey!, entry.publicKey, toAttachment(basename(path), new Uint8Array(readFileSync(path))));
        note.file = file;
        const problems = noteProblems(note);
        if (problems.length) throw new Error(problems.join(' '));
        await fileHost().put(blob);
        logger.info(`Sealed ${basename(path)} (${describeFile(file)}) for @${noteFor} and uploaded it as ${file.ref}.`);
      }
      const rec = await call(s, address, as, 'leaveNote', prepareNote(ps, entry.publicKey), [await sealNote(ps.secretKey!, entry.publicKey, note)]);
      r.acts.push({ ...rec, note: `act: @${as} leaves a note for @${noteFor}` });
      writeRoom(r);
    }
  }

  const read = opt('read');
  if (as && read) {
    const l = await readLedger(s, address);
    const entry = directory(l).find((d) => d.handle === read);
    if (!entry) throw new Error(`@${read} is not in the room's directory.`);
    const sk = roomMemberKey(as);
    if (!isMutual(l, sk, entry.publicKey)) throw new Error(`@${as} and @${read} are not matched.`);
    const theirs = (await pairNotes(l, sk, entry.publicKey)).theirs;
    if (!theirs) logger.info(`@${read} hasn't left a note for @${as} yet.`);
    else {
      logger.info(`@${read}'s note for @${as}: "${theirs.text}"${theirs.contact ? ` (${theirs.contact})` : ''}`);
      if (theirs.file) {
        const blob = await fileHost().get(theirs.file.ref);
        if (!blob) throw new Error(`The file host has nothing at ${theirs.file.ref}.`);
        // The ref comes from the note on chain, so openFile proves this is the blob @read sealed, then decrypts and checks it.
        const a = await openFile(sk, entry.publicKey, entry.publicKey, blob, theirs.file);
        const sha = createHash('sha256').update(a.bytes).digest('hex');
        logger.info(`  file: ${a.name}, ${describeFile(theirs.file)} (${a.bytes.length} bytes, sha256 ${sha.slice(0, 16)}…), opened with @${as}'s key and checked.`);
        const save = opt('save');
        if (save) {
          writeFileSync(save, a.bytes);
          logger.info(`  saved to ${save}`);
        }
      }
    }
  }

  const chatWith = opt('chat');
  if (as && chatWith) {
    const l = await readLedger(s, address);
    const entry = directory(l).find((d) => d.handle === chatWith);
    if (!entry) throw new Error(`@${chatWith} is not in the room's directory.`);
    const sk = roomMemberKey(as);
    if (!isMutual(l, sk, entry.publicKey)) throw new Error(`@${as} and @${chatWith} are not matched.`);
    const keys = await chatKeys(sk, entry.publicKey);
    const relays = nostrTransport(CHAT_RELAYS);
    try {
      // Read the thread: every stored event for the pair's relay key, opened with this pair's keys.
      const seen: ChatMessageData[] = [];
      const opening: Promise<unknown>[] = [];
      const finished = new Set<string>();
      const stop = relays.subscribe([keys.relayPk], (ev) => opening.push(openChat(keys, ev).then((m) => m && seen.push(m))), {
        onHistory: (url) => finished.add(url),
      });
      // Wait until every relay that is up has sent all it stores (its EOSE, after any older pages), for at most 15 s.
      const started = Date.now();
      while (Date.now() - started < 15_000) {
        await new Promise((res) => setTimeout(res, 250));
        const up = relays.status().filter((r) => r.up);
        if (up.length > 0 && up.every((r) => finished.has(r.url))) break;
      }
      await Promise.all(opening);
      const { messages, missing } = orderThread(seen);
      const done = [...finished].map((u) => u.replace('wss://', ''));
      logger.info(`Conversation @${as} and @${chatWith}: ${messages.length} message(s), full history from ${done.length} relay(s) (${done.join(', ') || 'none'}).`);
      if (missing.me || missing.them) logger.info(`  missing: ${missing.me} of @${as}'s, ${missing.them} of @${chatWith}'s`);
      for (const m of messages) {
        const who = m.from === 'me' ? as : chatWith;
        const file = m.file ? `  [${describeFile(m.file)}, ref ${m.file.ref}]` : '';
        logger.info(`  ${new Date(m.at).toISOString()}  @${who} #${m.seq}: ${JSON.stringify(m.text)}${file}`);
      }

      const text = opt('text') ?? '';
      const path = opt('file');
      if (text || path) {
        // The next message number comes from the history: without a full one it could reuse a number and hide a gap.
        if (finished.size === 0) throw new Error('No relay finished sending the thread, so the next message number is unknown. Nothing was sent.');
        let file: FileRef | undefined;
        let blob: Uint8Array | undefined;
        if (path) {
          // Same steps as a note's file: check it, seal it for this pair, and upload it only once the message is valid.
          ({ blob, file } = await sealFile(sk, entry.publicKey, toAttachment(basename(path), new Uint8Array(readFileSync(path)))));
        }
        const problems = chatProblems(text, file);
        if (problems.length) throw new Error(problems.join(' '));
        if (blob && file) {
          await fileHost().put(blob);
          logger.info(`Sealed ${basename(path!)} (${describeFile(file)}) for @${chatWith} and uploaded it as ${file.ref}.`);
        }
        const seq = nextSeq(messages);
        const ev = await sealChat(keys, { seq, at: Date.now(), text, ...(file ? { file } : {}) });
        const acks = await relays.publish(ev);
        if (acks < 1) throw new Error('No relay accepted the message. Nothing was sent.');
        logger.info(`@${as} to @${chatWith}: message #${seq} sent; ${acks} of ${CHAT_RELAYS.length} relays accepted it (event ${ev.id.slice(0, 16)}…).`);
      }
      stop();
    } finally {
      relays.close();
    }
  }

  const sync = opt('sync');
  if (sync) {
    r.acts.push(...(await syncMember(s, address, sync, 'act sync')));
    writeRoom(r);
  }

  const watch = opt('watch');
  if (watch) {
    const until = Date.now() + Number(watch) * 60_000;
    logger.info(`Watching for ${watch} min: cast clients ${keyed().join(', ')} sync every 20 s.`);
    while (Date.now() < until) {
      for (const h of keyed()) {
        const did = await syncMember(s, address, h, 'watch');
        if (did.length) {
          r.acts.push(...did);
          writeRoom(r);
        }
      }
      await new Promise((res) => setTimeout(res, 20_000));
    }
  }

  const status = opt('status');
  const l = await readLedger(s, address);
  if (status) {
    const sk = roomMemberKey(status);
    const others = directory(l).filter((d) => !samePoint(d.publicKey, publicKey(sk)));
    const mutual = others.filter((d) => isMutual(l, sk, d.publicKey));
    logger.info(`@${status}: ${admirerCount(l, sk)} sealed for them; mutual with: ${mutual.map((d) => '@' + d.handle).join(', ') || 'nobody'}`);
    for (const d of mutual) {
      const n = await pairNotes(l, sk, d.publicKey);
      const withFile = (x: Note) => (x.file ? ` + ${describeFile(x.file)}` : '');
      logger.info(
        `  @${d.handle}: my note ${n.mine ? `sent${withFile(n.mine)}` : 'not sent'}; their note ${n.theirs ? `"${n.theirs.text}" (${n.theirs.contact})${withFile(n.theirs)}` : 'not sent'}`,
      );
    }
  }
  logger.info(`Room ${address}: ${l.memberCount} members, ${l.signalCount} signals, ${l.matchCount} matches.`);
} catch (err) {
  logger.error(`room:act failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
