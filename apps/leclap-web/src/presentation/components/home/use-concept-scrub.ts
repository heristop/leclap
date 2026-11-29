import { useEffect, useSyncExternalStore, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { subscribe } from '@/lib/ticker';
import { blockProgress, blockWindow, pinnedProgress, type ConceptBlockId } from './concept-scroll.logic';

/** Wide and tall enough to hold the whole stage under the header; concept-scroll.css uses the same query. */
export const PINNED_QUERY = '(min-width: 64rem) and (min-height: 44rem)';
/** The header's height: the pinned stage sticks under it. */
export const STICKY_TOP = 64;
/** Breathing room kept around the pinned stage, in px. */
const FIT_MARGIN = 32;

export type ConceptDriver = 'css' | 'js';

const never = () => () => {};

/** The prerender has no driver: the finished composition. */
const serverDriver = (): ConceptDriver | null => null;

const detectDriver = (): ConceptDriver =>
  typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()') ? 'css' : 'js';

/**
 * Which driver runs the landing's scroll-linked motion, or none: CSS where view timelines exist, the frame loop
 * elsewhere, nothing on the server, in the prerender or under reduced motion (the finished state stands).
 */
export const useScrollDriver = (): ConceptDriver | null => {
  const reduced = useReducedMotion();
  const driver = useSyncExternalStore<ConceptDriver | null>(never, detectDriver, serverDriver);

  return reduced ? null : driver;
};

/**
 * Which driver scrubs the concept moment, or none. None on the server and in the prerendered HTML, and none
 * under reduced motion: the finished composition then simply stands. Where the browser has scroll-driven
 * animations, CSS drives it from the scroll timeline; elsewhere (Firefox at the time of writing) the
 * landing's one frame loop (lib/ticker.ts) writes the same `--p` the timeline would.
 */
export const useConceptScrub = (root: RefObject<HTMLElement | null>): ConceptDriver | null => {
  const pinned = useMediaQuery(PINNED_QUERY);
  const active = useScrollDriver();

  // Pinned, the stage has to fit under the header: past that height the canvas scales down (a transform, so
  // nothing reflows), never below 0.8, which the pinned query's minimum height guarantees.
  useEffect(() => {
    const element = root.current;
    const canvas = element?.querySelector<HTMLElement>('.concept-canvas');

    if (!element || !canvas || !active || !pinned) return () => {};

    const fit = () => {
      const room = globalThis.innerHeight - STICKY_TOP - FIT_MARGIN;

      element.style.setProperty('--fit', Math.max(0.8, Math.min(1, room / canvas.offsetHeight)).toFixed(3));
    };
    const observer = new ResizeObserver(fit);

    observer.observe(canvas);
    globalThis.addEventListener('resize', fit, { passive: true });

    return () => {
      observer.disconnect();
      globalThis.removeEventListener('resize', fit);
      element.style.removeProperty('--fit');
    };
  }, [root, active, pinned]);

  useEffect(() => {
    const element = root.current;

    if (!element || active !== 'js') return () => {};

    const blocks = [...element.querySelectorAll<HTMLElement>('[data-cx-block]')];
    let unsubscribe: (() => void) | null = null;
    let stale = true;

    // Reads every rect first, then writes: one layout read per frame, and only while the page scrolls.
    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      const viewport = globalThis.innerHeight;

      if (pinned) {
        const track = element.querySelector<HTMLElement>('.concept-track')?.getBoundingClientRect();

        if (track) element.style.setProperty('--p', pinnedProgress(track, viewport, STICKY_TOP).toFixed(4));

        return;
      }

      const readings = blocks.map((block) =>
        blockProgress(
          block.getBoundingClientRect(),
          viewport,
          blockWindow((block.dataset.cxBlock ?? 'write') as ConceptBlockId)
        )
      );

      for (const [index, block] of blocks.entries()) block.style.setProperty('--p', readings[index].toFixed(4));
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

      for (const block of blocks) block.style.removeProperty('--p');
    };
  }, [root, active, pinned]);

  return active;
};
