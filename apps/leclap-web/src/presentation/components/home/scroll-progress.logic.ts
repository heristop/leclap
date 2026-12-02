// Scroll maths shared by the landing's scroll-driven moments (the pinned determinism stage, the evidence pull
// request and the scrubbed renders), pure so it unit-tests without a page. A moment reads one progress, 0..1,
// and hands each element its window of it as custom properties; the CSS turns the shared `--p` into the
// element's own progress, so a scroll-driven timeline and the JavaScript fallback never disagree.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';

export interface StageWindow {
  from: number;
  to: number;
}

/**
 * The video's cursor as the page reads it (`--clip`): the share played while it plays, -1 before and after, so a
 * still diagram never shows a section as playing.
 */
export const clipCursor = (share: number): number => (share >= 0 && share <= 1 ? share : -1);

/**
 * Progress through a pinned track: 0 while its top is below the sticky line, then the share of its extra
 * height scrolled past, 1 once its stage is about to leave. A track no taller than the viewport is complete.
 */
export const pinnedProgress = (
  { top, height }: { top: number; height: number },
  viewport: number,
  stickyTop = 0
): number => {
  const travel = height - (viewport - stickyTop);

  if (travel <= 0) return 1;

  return clamp01((stickyTop - top) / travel);
};

/**
 * A block that scrolls with the page (the stacked layout on a phone) plays its own stage as it enters: its
 * progress runs through `window` from the moment its top crosses the bottom of the viewport until it is
 * fully on screen (or, taller than the viewport, until its top reaches the top). CSS says the same with
 * `animation-range: entry 0% contain 0%`.
 */
export const blockProgress = (
  { top, height }: { top: number; height: number },
  viewport: number,
  window: StageWindow
): number => {
  if (viewport <= 0) return window.to;

  const t = clamp01((viewport - top) / Math.min(height, viewport));

  return window.from + t * (window.to - window.from);
};
