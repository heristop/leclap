// How the take on the autotrim page folds as it scrolls through the viewport.

/** Where the fold happens as the strip scrolls through the viewport: the CSS view timeline's range… */
export const FOLD_RANGE = 'cover 30% cover 50%';
const FOLD_FROM = 0.3;
const FOLD_TO = 0.5;

/**
 * …and the same window read from the strip's box, for the frame loop where view timelines do not exist, and for the
 * state the page keeps in step (the selected tab, the line a screen reader hears). 0 as filmed, 1 autotrimmed.
 */
export function foldProgress({ top, height }: { top: number; height: number }, viewport: number): number {
  if (viewport <= 0) return 0;

  const cover = (viewport - top) / (viewport + height);

  return Math.min(1, Math.max(0, (cover - FOLD_FROM) / (FOLD_TO - FOLD_FROM)));
}
