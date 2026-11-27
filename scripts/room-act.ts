// Acts as a cast member in the open room, which is useful for the demo video:
// the browser plays one side and this script plays the other.
//   npm run room:act -- --as acme --seal alice        # acme seals a half for @alice
//   npm run room:act -- --sync acme                   # acme's client runs respond/confirm
//   npm run room:act -- --watch 10                    # every cast client syncs for 10 minutes
//   npm run room:act -- --admit probe [--headline 'x'] # self-admit a new handle (fresh key in .env.preview)
//   npm run room:act -- --as acme --note dopewilly --text 'Hi!' --contact t.me/acme  # after a match: acme's note
//   npm run room:act -- --status alice                # admirers / matches as alice sees them
// SPDX-License-Identifier: Apache-2.0
import { call, logger, openSession, readLedger } from '../src/session.js';
import { hexPoint } from '../src/deployments.js';
import { admirerCount, alreadySignalled, directory, handleBytes, isMutual, prepareNote, prepareSignal, publicKey, samePoint } from '../src/cleave.js';
import { encodeProfile } from '../src/profile.js';
import { noteLeft, pairNotes, sealNote } from '../src/note.js';
import { ROOM_CAST, roomAdminSecret } from '../src/room-public.js';
import { hasRoomMemberKey, memberState, readRoom, rememberOutgoing, roomMemberKey, syncMember, writeRoom } from '../src/room.js';

const argv = process.argv.slice(2);
const opt = (k: string) => {
  const i = argv.indexOf(`--${k}`);
  return i >= 0 ? argv[i + 1] : undefined;
};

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
      const note = { text: opt('text') ?? '', contact: opt('contact') ?? '' };
      const rec = await call(s, address, as, 'leaveNote', prepareNote(ps, entry.publicKey), [await sealNote(ps.secretKey!, entry.publicKey, note)]);
      r.acts.push({ ...rec, note: `act: @${as} leaves a note for @${noteFor}` });
      writeRoom(r);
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
      logger.info(`  @${d.handle}: my note ${n.mine ? 'sent' : 'not sent'}; their note ${n.theirs ? `"${n.theirs.text}" (${n.theirs.contact})` : 'not sent'}`);
    }
  }
  logger.info(`Room ${address}: ${l.memberCount} members, ${l.signalCount} signals, ${l.matchCount} matches.`);
} catch (err) {
  logger.error(`room:act failed: ${err instanceof Error ? (err.stack ?? err.message) : String(err)}`);
  process.exitCode = 1;
} finally {
  await s.stop();
}
