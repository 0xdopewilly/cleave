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
  // Arriving with a hash (/#how from another page): wait a frame for layout, then glide there.
  useEffect(() => {
    if (!window.location.hash) return;
    const id = window.setTimeout(() => scrollToHash(window.location.hash), 120);
    return () => window.clearTimeout(id);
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
