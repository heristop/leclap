import { useEffect, type RefObject } from 'react';
import { useMediaQuery } from '@/hooks/use-media-query';
import { subscribe } from '@/lib/ticker';
import { blockProgress, pinnedProgress } from '@/presentation/components/home/concept-scroll.logic';
import { passProgress, scrubTime } from '@/presentation/components/home/sample-scrub.logic';
import { PINNED_QUERY, useScrollDriver, type ConceptDriver } from '@/presentation/components/home/use-concept-scrub';
import { clipShare, evidenceBlockWindow, type EvidenceBlockId } from './evidence-scroll.logic';

/** The header's height: the pinned pull request sticks under it. */
const STICKY_TOP = 64;
/** Breathing room kept around the pinned stage, in px. */
const FIT_MARGIN = 32;
/** The pinned canvas scales down to fit a short window, never below this. */
const MIN_FIT = 0.78;
/** Start loading the clip this many viewports before it arrives. */
const LOAD_AHEAD = 2;

/** The gesture's progress, each stacked panel's own, and how far through the review clip the scroll is. */
type Reading = { progress: number; blocks: number[]; clip: number };

const readBlocks = (blocks: readonly HTMLElement[], viewport: number): number[] =>
  blocks.map((block) =>
    blockProgress(
      block.getBoundingClientRect(),
      viewport,
      evidenceBlockWindow((block.dataset.evBlock ?? 'diff') as EvidenceBlockId)
    )
  );

/**
 * Pinned, everything follows the track and the clip runs across the render and the player. Stacked, each panel
 * plays its own stage as it rises, and the clip plays as its screen passes through the viewport (a phone's
 * as-it-passes scrub, sample-scrub.logic.ts), so it runs while it can be seen.
 */
const read = (
  element: HTMLElement,
  blocks: readonly HTMLElement[],
  clip: HTMLVideoElement,
  pinned: boolean
): Reading | null => {
  const viewport = globalThis.innerHeight;

  if (pinned) {
    const track = element.querySelector<HTMLElement>('.evidence-track')?.getBoundingClientRect();

    if (!track) return null;
    const progress = pinnedProgress(track, viewport, STICKY_TOP);

    return { progress, blocks: [], clip: clipShare(progress) };
  }

  const readings = readBlocks(blocks, viewport);

  return {
    progress: readings.at(-1) ?? 1,
    blocks: readings,
    clip: passProgress(clip.getBoundingClientRect(), viewport),
  };
};

/** Seeks a clip without queuing: a seek asked for while one runs waits for it, and only the latest is kept. */
const createSeeker = (clip: HTMLVideoElement) => {
  let pending: number | null = null;

  const seek = (time: number) => {
    if (clip.readyState < 1 || clip.seeking) {
      pending = time;

      return;
    }
    pending = null;

    if (Math.abs(clip.currentTime - time) > 0.01) clip.currentTime = time;
  };
  const flush = () => {
    if (pending !== null) seek(pending);
  };

  return { seek, flush };
};

const writeProgress = (element: HTMLElement, blocks: readonly HTMLElement[], reading: Reading, pinned: boolean) => {
  if (pinned) {
    element.style.setProperty('--p', reading.progress.toFixed(4));

    return;
  }

  for (const [index, block] of blocks.entries()) block.style.setProperty('--p', reading.blocks[index].toFixed(4));
};

const clearProgress = (element: HTMLElement, blocks: readonly HTMLElement[]) => {
  element.style.removeProperty('--p');

  for (const block of blocks) block.style.removeProperty('--p');
};

/** Pinned, the canvas has to fit under the header: past that height it scales down (a transform, no reflow). */
const useFit = (root: RefObject<HTMLElement | null>, active: boolean) => {
  useEffect(() => {
    const element = root.current;
    const canvas = element?.querySelector<HTMLElement>('.evidence-canvas');

    if (!element || !canvas || !active) return () => {};

    const fit = () => {
      const room = globalThis.innerHeight - STICKY_TOP - FIT_MARGIN;

      element.style.setProperty('--fit', Math.max(MIN_FIT, Math.min(1, room / canvas.offsetHeight)).toFixed(3));
    };
    const observer = new ResizeObserver(fit);

    observer.observe(canvas);
    globalThis.addEventListener('resize', fit, { passive: true });

    return () => {
      observer.disconnect();
      globalThis.removeEventListener('resize', fit);
      element.style.removeProperty('--fit');
    };
  }, [root, active]);
};

/**
 * Which driver scrubs the evidence moment, or none (the server, the prerender, reduced motion: the finished pull
 * request stands and its clip keeps its controls). CSS drives the choreography where view timelines exist and the
 * landing's frame loop writes the same `--p` elsewhere; either way the loop reads the progress to scrub the review
 * clip, whose short-GOP encode keeps every seek to a few frames. Nothing loads until the pull request is near.
 */
export const useEvidenceScrub = (
  root: RefObject<HTMLElement | null>,
  video: RefObject<HTMLVideoElement | null>,
  length: number
): ConceptDriver | null => {
  const pinned = useMediaQuery(PINNED_QUERY);
  const active = useScrollDriver();

  useFit(root, Boolean(active) && pinned);

  useEffect(() => {
    const element = root.current;
    const clip = video.current;

    if (!element || !clip || !active) return () => {};

    const blocks = [...element.querySelectorAll<HTMLElement>('[data-ev-block]')];
    const seeker = createSeeker(clip);
    let loaded = false;
    let unsubscribe: (() => void) | null = null;
    let stale = true;

    clip.pause();

    const load = () => {
      const near = element.getBoundingClientRect().top < globalThis.innerHeight * LOAD_AHEAD;

      if (!near || loaded) return;
      loaded = true;
      clip.preload = 'auto';
      clip.load();
    };

    // Reads every rect first, then writes: one layout read per frame, and only while the page scrolls.
    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      load();
      const reading = read(element, blocks, clip, pinned);

      if (!reading) return;

      if (active === 'js') writeProgress(element, blocks, reading, pinned);
      seeker.seek(scrubTime(reading.clip, length));
    };

    const onScroll = () => {
      stale = true;
      unsubscribe ??= subscribe(tick);
    };

    clip.addEventListener('seeked', seeker.flush);
    clip.addEventListener('loadedmetadata', seeker.flush);
    globalThis.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      unsubscribe?.();
      clip.removeEventListener('seeked', seeker.flush);
      clip.removeEventListener('loadedmetadata', seeker.flush);
      globalThis.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      clearProgress(element, blocks);
    };
  }, [root, video, length, active, pinned]);

  return active;
};
