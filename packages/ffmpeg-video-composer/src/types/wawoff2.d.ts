// wawoff2 ships no types: the one call the Node WOFF2 decoder makes (src/services/html-node/woff2-node.ts).
declare module 'wawoff2' {
  export function decompress(woff2: Uint8Array): Promise<Uint8Array>;
}
