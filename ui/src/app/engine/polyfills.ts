// Midnight.js expects a global Buffer in the browser, as the official examples set in main.tsx.
// Only the live engine loads this, so the landing page stays free of it.
import { Buffer } from 'buffer';

const g = globalThis as unknown as { Buffer?: typeof Buffer };
if (!g.Buffer) g.Buffer = Buffer;
