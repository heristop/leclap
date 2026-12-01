import { useEffect, useRef, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { useReducedMotion } from '@/hooks/use-reduced-motion';
import { pinnedProgress } from './scroll-progress.logic';
import { beatAt, beatScrollTop, stageAt, stageFrame, type Beat } from './determinism-stage.logic';
import { STICKY_TOP } from './use-scroll-driver';

/** How much of the way to the scroll the shown progress closes each frame: a short glide, so a notched wheel
 * reads as one motion rather than steps (the same as the landing's other pinned stages). */
const GLIDE = 0.2;
/** Close enough to the scroll to stop gliding. */
const SETTLED = 0.0005;

/**
 * Where the person swap's clip flies from: run 2's card thumbnail, as an offset from the frame's centre and a scale
 * of the frame (--fly-dx, --fly-dy, --fly-s; determinism-stage.css flies .det-fly from there into the frame).
 */
/** Where run 2's thumbnail sits from the frame's centre, and its scale: the swap's clip flies from there. */
const measureFly = (element: HTMLElement): Record<string, string> => {
  const thumb = element.querySelector('.det-run-thumb[data-thumb="2"]')?.getBoundingClientRect();
  const frame = element.querySelector('.det-frame')?.getBoundingClientRect();

  // A short phone hides the cards' thumbnails: the clip then grows from the frame's centre.
  if (!thumb || !frame || frame.width === 0 || thumb.width === 0) return {};

  return {
    '--fly-dx': `${(thumb.left + thumb.width / 2 - frame.left - frame.width / 2).toFixed(1)}px`,
    '--fly-dy': `${(thumb.top + thumb.height / 2 - frame.top - frame.height / 2).toFixed(1)}px`,
    '--fly-s': (thumb.width / frame.width).toFixed(4),
  };
};

/**
 * Drives the pinned template stage from the scroll, its playhead, both ways: each frame it reads the track once,
 * glides the shown progress toward it, and writes the state as custom properties on the root (`--p`, `--zoom`, the
 * brackets' `--bx`/`--by`/`--bw`/`--bh`, `--wipe`, `--run2`; determinism-stage.css turns them into transforms,
 * opacity and a clip-path) with `data-beat` and `data-run`. It tells the section when the beat changes, which is
 * all React re-renders for (the lit lines, the values, the pressed states). Every layout read comes before the writes, once per frame, only while
 * the page scrolls or the glide settles, on the landing's shared frame loop. `seek` scrolls the page to a beat's
 * midpoint, so a press is a scroll: one source of truth, and the back gesture still works.
 */
export const useDeterminismStage = (
  root: RefObject<HTMLElement | null>,
  pinned: boolean,
  onBeat: (beat: Beat) => void
): { seek: (beat: Beat) => void } => {
  const reduced = useReducedMotion();
  const report = useRef(onBeat);

  useEffect(() => {
    report.current = onBeat;
  }, [onBeat]);

  useEffect(() => {
    const element = root.current;
    const track = element?.querySelector<HTMLElement>('.det-track');

    if (!element || !track || !pinned) return () => {};

    let unsubscribe: (() => void) | null = null;
    let stale = true;
    let shown: number | null = null;
    let beat: Beat | null = null;

    const glide = (target: number) => {
      if (shown === null || Math.abs(target - shown) < SETTLED) return target;

      return shown + (target - shown) * GLIDE;
    };

    const tick = () => {
      const target = pinnedProgress(track.getBoundingClientRect(), globalThis.innerHeight, STICKY_TOP);
      const fly = measureFly(element);
      const settled = shown !== null && Math.abs(target - shown) < SETTLED;

      if (!stale && settled) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;

      const progress = glide(target);

      shown = progress;

      element.style.setProperty('--p', progress.toFixed(4));

      for (const [name, value] of Object.entries({ ...stageFrame(progress), ...fly })) {
        element.style.setProperty(name, value);
      }

      const next = beatAt(progress);

      if (next === beat) return;

      beat = next;
      element.dataset.beat = next;
      element.dataset.run = String(stageAt(progress).run);
      report.current(next);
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

      for (const name of ['--p', '--fly-dx', '--fly-dy', '--fly-s', ...Object.keys(stageFrame(0))]) {
        element.style.removeProperty(name);
      }
      delete element.dataset.beat;
      delete element.dataset.run;
    };
  }, [root, pinned]);

  const seek = (target: Beat) => {
    const track = root.current?.querySelector<HTMLElement>('.det-track');

    if (!track) return;

    const box = track.getBoundingClientRect();
    const top = beatScrollTop(
      target,
      { top: box.top + globalThis.scrollY, height: box.height },
      globalThis.innerHeight,
      STICKY_TOP
    );

    globalThis.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
  };

  return { seek };
};
