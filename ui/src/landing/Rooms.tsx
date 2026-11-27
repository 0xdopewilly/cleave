import { motion } from 'motion/react';
import { EASE_OUT } from '../lib/motion';

// Rooms where asking first costs something. Hiring is the flagship.

const ROOMS = [
  { k: 'Hiring', q: 'Would you leave for us?', d: 'Tell three companies you’re open. Your boss never finds out you looked.', flag: true },
  { k: 'Co-founders', q: 'Want to build this together?', d: 'Ask the person you actually want, without making the next dinner weird.' },
  { k: 'Acquisitions', q: 'Would you sell?', d: 'Signal interest in a company without moving its price or its mood.' },
  { k: 'Investors', q: 'Would you lead this round?', d: 'Find out who’s keen before anyone has to say it out loud.' },
  { k: 'Old colleagues', q: 'Work together again?', d: 'Reopen a door, and only find out it’s open if they want it too.' },
];

export function Rooms() {
  return (
    <section className="section rooms" id="rooms">
      <div className="wrap">
        <div className="sec-head sec-head-row">
          <div>
            <span className="eyebrow">
              <span className="n">04</span> Rooms
            </span>
            <h2 className="h2">
              Anywhere asking first <span className="dim">costs you something.</span>
            </h2>
          </div>
          <p className="lead">
            A room is a group of verified members, like engineers at one company and the startups hiring them. Same contract, different room.
          </p>
        </div>
        <ul className="room-grid">
          {ROOMS.map((r, i) => (
            <motion.li
              key={r.k}
              className={`room${r.flag ? ' is-flag' : ''}`}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '0px 0px -12% 0px' }}
              transition={{ duration: 0.8, ease: EASE_OUT, delay: (i % 3) * 0.06 }}
            >
              <div className="room-top">
                <span className="room-k mono">{r.k}</span>
                {r.flag && <span className="room-flag mono">Flagship</span>}
              </div>
              <p className="room-q">{r.q}</p>
              <p className="room-d">{r.d}</p>
              <span className="room-mark" aria-hidden>
                <i />
                <i />
              </span>
            </motion.li>
          ))}
        </ul>
        <div className="room-find">
          <span className="label">Finding people</span>
          <ul>
            <li>Search a room by handle, role or what someone is open to. It runs on your device and sends nothing.</li>
            <li>
              Or share your link, <code>cleave-midnight.vercel.app/u/handle</code>, with a QR code for events. Opening it seals nothing.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
