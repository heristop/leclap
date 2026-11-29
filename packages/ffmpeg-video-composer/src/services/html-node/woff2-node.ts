// Node only: unpacks a WOFF2 font to its sfnt with wawoff2 (WebAssembly, no native build, no fontTools).
// Registered by the Node entry (registerWoff2Decoder); the browser and React Native builds never import it.

// wawoff2 hands back a view on its WebAssembly heap, which the next call reuses: the calls queue one behind
// the other, and each result is copied off the heap before the next one runs.
let queue: Promise<unknown> = Promise.resolve();

async function decodeNow(bytes: Uint8Array): Promise<Uint8Array> {
  const { decompress } = await import('wawoff2');

  return new Uint8Array(await decompress(bytes));
}

/** The TrueType/OpenType bytes inside a WOFF2 file. */
export function decodeWoff2(bytes: Uint8Array): Promise<Uint8Array> {
  const decoded = queue.then(() => decodeNow(bytes));

  queue = decoded.catch(() => null);

  return decoded;
}
