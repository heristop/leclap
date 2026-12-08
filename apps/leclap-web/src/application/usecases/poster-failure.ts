// What a failed poster says, as keys of the `process` namespace: the engine's PosterError is matched by name and
// code (it is not a static export of the browser entry), never by `instanceof`.
export type PosterFailureKey = 'export.posterErrors.webp' | 'export.posterErrors.failed';

export function posterFailureKey(error: unknown): PosterFailureKey {
  const named = error as { name?: unknown; code?: unknown } | null;

  if (named?.name === 'PosterError' && named.code === 'poster_webp_unavailable') return 'export.posterErrors.webp';

  return 'export.posterErrors.failed';
}
