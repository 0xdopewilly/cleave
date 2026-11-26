import { Hero } from './Hero';
import { Protocol } from './Protocol';
import { ChainSees } from './ChainSees';
import { IndexTable } from './Index';
import { Board, Colophon, Footnotes, Manifesto } from './Closing';
import { Ticker } from '../components/Ticker';
import './landing.css';

export default function Landing() {
  return (
    <main>
      <Hero />
      <Ticker />
      <Protocol />
      <ChainSees />
      <IndexTable />
      <Board />
      <Manifesto />
      <Footnotes />
      <Colophon />
    </main>
  );
}
