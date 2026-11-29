import { useEffect, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { joinProgress } from './composite-join.logic';
import { useScrollDriver, type ConceptDriver } from './use-concept-scrub';

/**
 * Drives the template composite's entrance: the two panes closing their gap as the render pane rises into view.
 * Where view timelines exist, composite-join.css runs it from the scroll position; elsewhere the landing's one
 * frame loop (lib/ticker.ts) writes the same `--join` onto the figure, only while the page scrolls. No driver on
 * the server, in the prerender or under reduced motion: the panes then simply stand joined.
 */
export const useCompositeJoin = (
  figure: RefObject<HTMLElement | null>,
  pane: RefObject<HTMLElement | null>
): ConceptDriver | null => {
  const driver = useScrollDriver();

  useEffect(() => {
    const root = figure.current;
    const seam = pane.current;

    if (!root || !seam || driver !== 'js') return () => {};

    let unsubscribe: (() => void) | null = null;
    let stale = true;

    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      root.style.setProperty('--join', joinProgress(seam.getBoundingClientRect(), globalThis.innerHeight).toFixed(4));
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
      root.style.removeProperty('--join');
    };
  }, [figure, pane, driver]);

  return driver;
};
