// What a failed poster says, as keys of the `process` namespace: the engine's PosterError is matched by name and
// code (it is not a static export of the browser entry), never by `instanceof`.
export type PosterFailureKey = 'export.posterErrors.webp' | 'export.posterErrors.failed';

export function posterFailureKey(error: unknown): PosterFailureKey {
  const named = error as { name?: unknown; code?: unknown } | null;

  if (named?.name === 'PosterError' && named.code === 'poster_webp_unavailable') return 'export.posterErrors.webp';

  return 'export.posterErrors.failed';
}

/** Whether the engine left the footer out of a poster it still wrote (its warning ends `the poster has no footer`). */
export const footerDropped = (warnings: readonly string[]): boolean =>
  warnings.some((warning) => warning.endsWith('the poster has no footer'));
