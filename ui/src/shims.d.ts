// sim.ts (shared with the Node tests) names Buffer in a helper the browser never calls.
declare const Buffer: { from(u: Uint8Array): { toString(enc: string): string } };
