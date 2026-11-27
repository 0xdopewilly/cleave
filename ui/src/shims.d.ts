// sim.ts (shared with the Node tests) names Buffer in a helper the browser never calls.
declare const Buffer: { from(u: Uint8Array): { toString(enc: string): string } };

/** Hash of the circuit keys this build serves under /zk/<tag>/ (see vite.config.ts). */
declare const __ZK_TAG__: string;
