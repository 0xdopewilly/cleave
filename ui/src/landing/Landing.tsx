import { useEffect } from 'react';
import { Hero } from './Hero';
import { Story } from './Story';
import { After } from './After';
import { Seats } from './Seats';
import { Rooms } from './Rooms';
import { Midnight } from './Midnight';
import { Cta, Footer } from './Closing';
import { scrollToHash } from '../components/Nav';
import './landing.css';

export default function Landing() {
  // Arriving with a hash (/#how from another page): wait a moment for layout, then glide there. Sections above the
  // target can still grow after the first paint (the story measures itself, fonts swap in), which would leave the glide
  // short, so while the page settles, aim again whenever its height changes. Stop once the reader takes over.
  useEffect(() => {
    const hash = window.location.hash;
    if (!hash) return;
    let aim = window.setTimeout(() => scrollToHash(hash), 120);
    const ro = new ResizeObserver(() => {
      window.clearTimeout(aim);
      aim = window.setTimeout(() => scrollToHash(hash), 120);
    });
    ro.observe(document.body);
    const stop = () => ro.disconnect();
    const end = window.setTimeout(stop, 2500);
    const opts = { passive: true, once: true } as const;
    window.addEventListener('wheel', stop, opts);
    window.addEventListener('touchstart', stop, opts);
    window.addEventListener('keydown', stop, { once: true });
    return () => {
      window.clearTimeout(aim);
      window.clearTimeout(end);
      stop();
      window.removeEventListener('wheel', stop);
      window.removeEventListener('touchstart', stop);
      window.removeEventListener('keydown', stop);
    };
  }, []);
  return (
    <>
      <main>
        <Hero />
        <Story />
        <After />
        <Seats />
        <Rooms />
        <Midnight />
        <Cta />
      </main>
      <Footer />
    </>
  );
}
