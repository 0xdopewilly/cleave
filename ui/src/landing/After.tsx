import { motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// After the match: the note with a file, the conversation, and the stamp. Each card draws a small,
// static piece of the app above its words, the way the Midnight bento does.

function NoteViz() {
  return (
    <div className="av av-note" aria-hidden>
      <span className="av-meta mono">Note from @you</span>
      <p className="av-text">Happy to talk. My CV is attached.</p>
      <span className="av-file">
        <span className="av-kind mono">PDF</span>
        <span className="av-file-t">
          <b>resume.pdf</b>
          <span className="mono">52 KB · sealed for the pair</span>
        </span>
      </span>
    </div>
  );
}

function ChatViz() {
  return (
    <div className="av av-chat" aria-hidden>
      <span className="av-bubble is-them">Free on Tuesday at 3?</span>
      <span className="av-bubble is-you">Works. Sending the brief now.</span>
      <span className="av-meta mono av-sent">Sent · 5 of 5 relays</span>
    </div>
  );
}

function StampViz() {
  return (
    <div className="av av-stamp" aria-hidden>
      <span className="av-file">
        <span className="av-kind mono">PDF</span>
        <span className="av-file-t">
          <b>role-brief.pdf</b>
          <span className="mono">hashed on your device</span>
        </span>
      </span>
      <span className="av-stamped mono">
        <i /> Stamped by @acme · block 293,509
      </span>
    </div>
  );
}

const CARDS = [
  {
    k: 'Note',
    where: 'On chain',
    Viz: NoteViz,
    title: 'A note, with a file.',
    body: 'One note each, sealed for the pair and written on chain at a fixed size. It can carry a PDF or Word file up to 2 MB, such as a résumé, that only your match can open.',
  },
  {
    k: 'Messages',
    where: 'Off chain, free',
    Viz: ChatViz,
    title: 'Then keep talking.',
    body: 'End-to-end encrypted messages over public Nostr relays, as many as you like. No fee and no wallet prompt. Deniable on purpose: either of you could have written any line.',
  },
  {
    k: 'Stamp',
    where: 'On chain, optional',
    Viz: StampViz,
    title: 'Stamp it, if you want a record.',
    body: 'Record a file’s SHA-256 on chain for the match. Only your match can check who stamped it, and unlike a message, a stamp can’t be denied.',
  },
];

export function After() {
  return (
    <section className="section after" id="after">
      <div className="wrap">
        <div className="sec-head sec-head-row">
          <div>
            <span className="eyebrow">
              <span className="n">02</span> After the match
            </span>
            <h2 className="h2">
              Then it’s just <span className="dim">the two of you.</span>
            </h2>
          </div>
          <p className="lead">A match opens a channel only the pair can read. Leave a note, keep talking, and stamp a file if you want it on the record.</p>
        </div>
        <ul className="after-grid">
          {CARDS.map(({ k, where, Viz, title, body }, i) => (
            <motion.li
              key={k}
              className="after-card"
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '0px 0px -12% 0px' }}
              transition={{ duration: 0.8, ease: EASE_OUT, delay: i * 0.06 }}
            >
              <div className="after-top">
                <span className="after-k mono">{k}</span>
                <span className="after-where mono">{where}</span>
              </div>
              <Viz />
              <h3 className="after-title">{title}</h3>
              <p className="after-text">{body}</p>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  );
}
