import { useEffect, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { DETERMINISM_RUNS, activeLane, litFields } from './determinism-runs.logic';

/**
 * Lights the template's slots for the run under the middle of the viewport, and keeps them lit for as long as it
 * is there: writes the fields that run fills as `data-lit` on the pipeline (determinism-runs.css paints them),
 * and removes it before the first lane and after the last. One layout read per frame, and only while the page
 * scrolls, on the landing's shared frame loop (lib/ticker.ts). Does nothing without `enabled` (the prerender,
 * reduced motion): the slots then stand tinted, the finished state.
 */
export const useActiveLane = (pipeline: RefObject<HTMLElement | null>, enabled: boolean) => {
  useEffect(() => {
    const element = pipeline.current;

    if (!element || !enabled) return () => {};

    const lanes = [...element.querySelectorAll<HTMLElement>('[data-det-lane]')];
    let current: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let stale = true;

    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      current = activeLane(
        lanes.map((lane) => lane.getBoundingClientRect()),
        globalThis.innerHeight / 2,
        current
      );

      const run = current === null ? undefined : DETERMINISM_RUNS[current - 1];

      if (!run) {
        delete element.dataset.lit;

        return;
      }

      element.dataset.lit = litFields(run).join(' ');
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
      delete element.dataset.lit;
    };
  }, [pipeline, enabled]);
};
