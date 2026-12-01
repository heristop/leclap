import { useEffect, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import { clipCursor, pinnedProgress } from './scroll-progress.logic';
import { passProgress, scrubTime } from './sample-scrub.logic';

/** How the scroll drives the render: with the pinned stage on desktop, as its screen passes on phones. */
export type ScrubMode = 'pinned' | 'pass';

/** A pinned track the clip plays in, and the share of its scroll it plays over. */
export interface PinnedWindow {
  /** A selector for the pinned track, an ancestor of the clip's root. */
  track: string;
  from: number;
  to: number;
}

/** Start loading the clip this many viewports before it arrives. */
const LOAD_AHEAD = 2;

/**
 * How far through the video the scroll is. Pinned, its share of the pinned track's progress plays it (the same
 * progress the CSS reads, from the same track); stacked, it plays as its screen crosses the viewport.
 */
const readShare = (
  mode: ScrubMode,
  root: HTMLElement,
  screen: HTMLElement | null,
  stickyTop: number,
  pin?: PinnedWindow
) => {
  const viewport = globalThis.innerHeight;

  if (mode === 'pinned' && pin) {
    const track = root.closest<HTMLElement>(pin.track)?.getBoundingClientRect();

    return track ? (pinnedProgress(track, viewport, stickyTop) - pin.from) / (pin.to - pin.from) : null;
  }

  const box = screen?.getBoundingClientRect();

  return box ? passProgress(box, viewport) : null;
};

/** The render's clock for a pinned stage that plays it across several beats, or null to fall back to its window. */
const clockTime = (
  root: HTMLElement,
  clock: ((progress: number) => number) | undefined,
  pin: PinnedWindow | undefined,
  stickyTop: number
): number | null => {
  const track = clock && pin ? root.closest<HTMLElement>(pin.track)?.getBoundingClientRect() : undefined;

  if (!clock || !track) return null;

  return clock(pinnedProgress(track, globalThis.innerHeight, stickyTop));
};

/**
 * Scroll scrubs a render: each frame of scroll sets the clip's time and hands the page the video's cursor as
 * `--clip` (scroll-progress.logic.ts `clipCursor`), both ways, without a re-render. The clip is a short-GOP encode (a keyframe every half second,
 * no B-frames), so a seek decodes a few frames at most; a seek asked for while one runs waits for it and only
 * the latest is kept. Nothing loads until the stage is near.
 */
export const useSampleScrub = ({
  mode,
  root,
  screen,
  video,
  length,
  fps,
  stickyTop,
  pin,
  clock,
}: {
  mode: ScrubMode | null;
  root: RefObject<HTMLElement | null>;
  screen: RefObject<HTMLElement | null>;
  video: RefObject<HTMLVideoElement | null>;
  length: number;
  fps: number;
  stickyTop: number;
  /** Pinned in a track of its own (the template stage), rather than the concept moment's. */
  pin?: PinnedWindow;
  /** Pinned, the render's clock as a function of the track's progress, in place of its window (the template stage
   * plays one render across several beats). */
  clock?: (progress: number) => number;
}) => {
  const pinTrack = pin?.track;
  const pinFrom = pin?.from;
  const pinTo = pin?.to;

  useEffect(() => {
    const pinned =
      pinTrack === undefined || pinFrom === undefined || pinTo === undefined
        ? undefined
        : { track: pinTrack, from: pinFrom, to: pinTo };
    const element = root.current;
    const clip = video.current;

    if (!element || !clip || !mode) return () => {};

    clip.pause();
    let loaded = false;
    let pending: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let stale = true;

    // A video shows its poster until it plays or seeks, so the first seek always happens, even to 0: otherwise a
    // render whose poster is its last frame would stand finished while the scroll holds it on its first.
    let primed = false;
    const seek = (time: number) => {
      if (clip.readyState < 1 || clip.seeking) {
        pending = time;

        return;
      }
      pending = null;

      if (primed && Math.abs(clip.currentTime - time) <= 0.01) return;

      primed = true;
      clip.currentTime = time;
    };
    const flush = () => {
      if (pending !== null) seek(pending);
    };

    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;

      if (!loaded && element.getBoundingClientRect().top < globalThis.innerHeight * LOAD_AHEAD) {
        loaded = true;
        clip.preload = 'auto';
        clip.load();
      }

      const clocked = clockTime(element, clock, pinned, stickyTop);

      if (clocked !== null) {
        seek(Math.min(clocked, length - 1 / fps));

        return;
      }

      const share = readShare(mode, element, screen.current, stickyTop, pinned);

      if (share === null) return;

      element.style.setProperty('--clip', clipCursor(share).toFixed(4));
      seek(scrubTime(clamp01(share), length, fps));
    };

    const onScroll = () => {
      stale = true;
      unsubscribe ??= subscribe(tick);
    };

    clip.addEventListener('seeked', flush);
    clip.addEventListener('loadedmetadata', flush);
    globalThis.addEventListener('scroll', onScroll, { passive: true });
    globalThis.addEventListener('resize', onScroll, { passive: true });
    onScroll();

    return () => {
      unsubscribe?.();
      clip.removeEventListener('seeked', flush);
      clip.removeEventListener('loadedmetadata', flush);
      globalThis.removeEventListener('scroll', onScroll);
      globalThis.removeEventListener('resize', onScroll);
      element.style.removeProperty('--clip');
    };
  }, [mode, root, screen, video, length, fps, stickyTop, pinTrack, pinFrom, pinTo, clock]);
};
