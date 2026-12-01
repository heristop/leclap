import { useEffect, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { subscribe } from '@/lib/ticker';
import { pinnedProgress } from './scroll-progress.logic';
import { DETERMINISM_RUNS, FIELD_NAMES, laneAt, litFields, stepAt } from './determinism-runs.logic';
import { PINNED_QUERY, STICKY_TOP } from './use-scroll-driver';

/** Breathing room kept around the pinned pipeline, in px. */
const FIT_MARGIN = 32;
/** How much of the way to the scroll the shown progress closes each frame: a short glide, so a notched wheel
 * reads as one motion rather than steps. */
const GLIDE = 0.2;
/** Close enough to the scroll to stop gliding. */
const SETTLED = 0.0005;
/** The pipeline never shrinks past this to fit a short laptop screen. */
const MIN_FIT = 0.78;

/** Whether the pipeline pins: a wide, tall viewport, with the scroll allowed to drive motion. */
export const useDeterminismPinned = (scrubbing: boolean) => useMediaQuery(PINNED_QUERY) && scrubbing;

/**
 * Drives the pinned pipeline from the scroll, one screen per step: writes its progress as `--p` on the section,
 * glided toward the scroll a little each frame so the motion stays fluid between wheel notches
 * (determinism-runs.css turns it into each lane's own progress and focus), names the step on show as `data-step`
 * (its caption shows), lights the slots that step's lane fills (all four over the template and the hold) as
 * `data-lit` on the pipeline, and hands over `--fit` so a laptop a little short for the pipeline scales it down
 * from its top. One layout read per frame, only while the page scrolls or the glide settles, on the landing's
 * shared frame loop.
 */
export const useDeterminismPin = (root: RefObject<HTMLElement | null>, pinned: boolean) => {
  useEffect(() => {
    const element = root.current;
    const track = element?.querySelector<HTMLElement>('.det-track');
    const canvas = element?.querySelector<HTMLElement>('.det-canvas');
    const pipeline = element?.querySelector<HTMLElement>('.det-pipeline');

    if (!element || !track || !canvas || !pipeline || !pinned) return () => {};

    let unsubscribe: (() => void) | null = null;
    let stale = true;
    let shown: number | null = null;

    /** The progress to show this frame: the scroll's, glided toward from the last frame's. */
    const glide = (target: number) => {
      if (shown === null || Math.abs(target - shown) < SETTLED) return target;

      return shown + (target - shown) * GLIDE;
    };

    const tick = () => {
      const viewport = globalThis.innerHeight;
      const target = pinnedProgress(track.getBoundingClientRect(), viewport, STICKY_TOP);
      const settled = shown !== null && Math.abs(target - shown) < SETTLED;

      if (!stale && settled) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;

      const progress = glide(target);

      shown = progress;

      const step = stepAt(progress);
      const lane = laneAt(progress);
      const run = lane === null || step === 'all' ? undefined : DETERMINISM_RUNS[lane - 1];
      const room = viewport - STICKY_TOP - FIT_MARGIN;

      element.style.setProperty('--p', progress.toFixed(4));
      element.style.setProperty('--fit', Math.max(MIN_FIT, Math.min(1, room / canvas.offsetHeight)).toFixed(3));
      element.dataset.step = step;
      pipeline.dataset.lit = (run ? litFields(run) : FIELD_NAMES).join(' ');
    };

    const onScroll = () => {
      stale = true;
      unsubscribe ??= subscribe(tick);
    };

    globalThis.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      unsubscribe?.();
      globalThis.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      element.style.removeProperty('--p');
      element.style.removeProperty('--fit');
      delete element.dataset.step;
      delete pipeline.dataset.lit;
    };
  }, [root, pinned]);
};
