import { useEffect, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import { clipCursor, pinnedProgress, stageShare } from './concept-scroll.logic';
import { passProgress, scrubTime } from './sample-scrub.logic';

/** How the scroll drives the render: with the pinned stage on desktop, as its screen passes on phones. */
export type ScrubMode = 'pinned' | 'pass';

/** Start loading the clip this many viewports before it arrives. */
const LOAD_AHEAD = 2;

/**
 * How far through the video the scroll is. Pinned, the render stage of the concept's one progress plays it (the
 * same progress the CSS reads, from the same track); stacked, it plays as its screen crosses the viewport.
 */
const readShare = (mode: ScrubMode, root: HTMLElement, screen: HTMLElement | null, stickyTop: number) => {
  const viewport = globalThis.innerHeight;

  if (mode === 'pinned') {
    const track = root.querySelector<HTMLElement>('.concept-track')?.getBoundingClientRect();

    return track ? stageShare(pinnedProgress(track, viewport, stickyTop), 'render') : null;
  }

  const box = screen?.getBoundingClientRect();

  return box ? passProgress(box, viewport) : null;
};

/**
 * Scroll scrubs the concept moment's render: each frame of scroll sets the clip's time and hands the page the
 * video's cursor as `--clip` (concept-scroll.logic.ts `clipCursor`), from which the CSS lights the excerpt's
 * section and the timeline's bar and moves its playhead, so the template, the timeline and the video follow the
 * scroll together, both ways, without a re-render. The clip is a short-GOP encode (a keyframe every half second,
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
}: {
  mode: ScrubMode | null;
  root: RefObject<HTMLElement | null>;
  screen: RefObject<HTMLElement | null>;
  video: RefObject<HTMLVideoElement | null>;
  length: number;
  fps: number;
  stickyTop: number;
}) => {
  useEffect(() => {
    const element = root.current;
    const clip = video.current;

    if (!element || !clip || !mode) return () => {};

    clip.pause();
    let loaded = false;
    let pending: number | null = null;
    let unsubscribe: (() => void) | null = null;
    let stale = true;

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

      const share = readShare(mode, element, screen.current, stickyTop);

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
  }, [mode, root, screen, video, length, fps, stickyTop]);
};
