import { useEffect, useState, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { pinnedProgress } from './scroll-progress.logic';
import { STICKY_TOP } from './use-scroll-driver';

/** How much of the way to the scroll the shown progress closes each frame: the landing's pinned stages' glide. */
const GLIDE = 0.2;
/** Close enough to the scroll to stop gliding. */
const SETTLED = 0.0005;
/** The progress React hears about, in steps: fine enough for a character a frame, coarse enough to skip no-ops. */
const STEP = 1 / 2000;

const quantize = (value: number): number => Math.round(value / STEP) * STEP;

/**
 * The agent terminal's playhead: while pinned, the share of its track scrolled past, glided like the landing's other
 * pinned stages on the shared frame loop and handed to React in fine steps (the terminal re-renders a few short rows,
 * nothing else). Unpinned (reduced motion, the prerender, a phone, a short window) the session stands finished: 1.
 */
export const useAgentTerminal = (root: RefObject<HTMLElement | null>, pinned: boolean): number => {
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    const track = root.current?.querySelector<HTMLElement>('.agt-track');

    if (!track || !pinned) return () => {};

    let unsubscribe: (() => void) | null = null;
    let stale = true;
    let shown: number | null = null;

    const tick = () => {
      const target = pinnedProgress(track.getBoundingClientRect(), globalThis.innerHeight, STICKY_TOP);
      const settled = shown !== null && Math.abs(target - shown) < SETTLED;

      if (!stale && settled) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      shown = shown === null || settled ? target : shown + (target - shown) * GLIDE;
      setProgress(quantize(shown));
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
    };
  }, [root, pinned]);

  return pinned ? progress : 1;
};
