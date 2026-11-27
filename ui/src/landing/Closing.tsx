import { useRef } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import { follow } from '../components/Nav';
import { Arrow, GitHubIcon, Mark, REPO } from '../components/Brand';
import room from '../../../deployments/preview-room.json';

const go = (href: string) => (e: React.MouseEvent) => {
  e.preventDefault();
  follow(href);
};

export function Cta() {
  return (
    <section className="cta-sec">
      <div className="wrap">
        <div className="cta inverse">
          <div className="cta-copy">
            <h2 className="h2">
              Say it once.
              <br />
              <span className="dim">Only they can answer.</span>
            </h2>
            <p className="lead">Try it in your browser with the Sandbox, or bring Lace and seal a real half in the open room on Midnight Preview.</p>
          </div>
          <div className="cta-actions">
            <a href="/app" className="btn lg cta-primary" onClick={go('/app')}>
              Open the Sandbox <Arrow />
            </a>
            <a href="/app?mode=live" className="btn lg ghost cta-ghost" onClick={go('/app?mode=live')}>
              Go live with Lace
            </a>
          </div>
          <span className="cta-mark" aria-hidden>
            <Mark size={340} />
          </span>
        </div>
      </div>
    </section>
  );
}

const COLS = [
  {
    h: 'Product',
    l: [
      { t: 'Sandbox', href: '/app' },
      { t: 'Live room', href: '/app?mode=live' },
      { t: 'Deck', href: '/deck' },
    ],
  },
  {
    h: 'Docs',
    l: [
      { t: 'Quickstart', href: '/docs/quickstart' },
      { t: 'How it works', href: '/docs/how-it-works' },
      { t: 'Contract', href: '/docs/contract' },
    ],
  },
  {
    h: 'Source',
    l: [
      { t: 'GitHub', href: REPO, ext: true },
      { t: 'Contract source', href: `${REPO}/blob/main/contract/cleave.compact`, ext: true },
      { t: 'Apache-2.0', href: `${REPO}/blob/main/LICENSE`, ext: true },
    ],
  },
];

export function Footer() {
  const ref = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end end'] });
  const y = useTransform(scrollYProgress, [0, 1], ['38%', '0%']);
  const addr = room.contract.address as string;
  return (
    <footer className="footer" ref={ref}>
      <div className="wrap">
        <div className="foot-top">
          <div className="foot-brand">
            <a href="/" className="nav-brand" onClick={go('/')}>
              <Mark /> <span>Cleave</span>
            </a>
            <p className="dim">
              cleave (v.): to split apart; to cling together.
              <br />
              Double-blind matching on Midnight.
            </p>
            <a className="foot-gh" href={REPO} target="_blank" rel="noreferrer">
              <GitHubIcon /> 0xdopewilly/cleave
            </a>
          </div>
          {COLS.map((c) => (
            <div key={c.h} className="foot-col">
              <span className="label">{c.h}</span>
              <ul>
                {c.l.map((l) => (
                  <li key={l.t}>
                    {'ext' in l && l.ext ? (
                      <a className="ulink" href={l.href} target="_blank" rel="noreferrer">
                        {l.t}
                      </a>
                    ) : (
                      <a className="ulink" href={l.href} onClick={go(l.href)}>
                        {l.t}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="foot-meta mono">
          <span>
            Open room {addr.slice(0, 10)}…{addr.slice(-6)} · Midnight Preview
          </span>
          <span>Built for the Midnight Buildathon, Wave 3</span>
        </div>
      </div>
      <div className="foot-word" aria-hidden>
        <motion.span style={{ y }}>Cleave</motion.span>
      </div>
    </footer>
  );
}
