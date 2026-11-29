import { useEffect, useState, type RefObject } from 'react';
import { subscribe } from '@/lib/ticker';
import { passProgress, scrubTime, stickyProgress } from './sample-scrub.logic';
import { sceneAt, type SceneMoment } from './type-impact-scenes.logic';

/** How the scroll drives the render: pinned under the header on desktop, as the screen passes on phones. */
export type ScrubMode = 'pinned' | 'pass';

/** Where the pinned figure sticks: under the 64 px header, with a little air. */
export const SCRUB_STICKY_TOP = 80;
/** Room kept under the pinned figure, in px. */
const FIT_MARGIN = 16;
/** The pinned figure scales down to fit a short window, never below this. */
const MIN_FIT = 0.7;
/** Start loading the clip this many viewports before it arrives. */
const LOAD_AHEAD = 2;

const sameMoment = (a: SceneMoment, b: SceneMoment) => a.scene === b.scene && a.phase === b.phase;

/**
 * Scroll scrubs the template composite's render: each frame of scroll sets the clip's time, moves the
 * timeline's playhead (a CSS variable, no re-render) and reports the section and phase, re-rendering only when
 * one changes, so the excerpt, the timeline and the trace follow the scroll both ways. The clip is a short-GOP
 * encode (a keyframe every half second, no B-frames), so a seek decodes a few frames at most; a seek asked for
 * while one is running waits for it and only the latest is kept. Nothing loads until the composite is near.
 */
export const useSampleScrub = ({
  mode,
  track,
  figure,
  screen,
  video,
  playhead,
  length,
}: {
  mode: ScrubMode | null;
  track: RefObject<HTMLElement | null>;
  figure: RefObject<HTMLElement | null>;
  screen: RefObject<HTMLElement | null>;
  video: RefObject<HTMLVideoElement | null>;
  playhead: RefObject<HTMLElement | null>;
  length: number;
}): SceneMoment => {
  const [moment, setMoment] = useState<SceneMoment>({ scene: 0, phase: 'reveal' });

  // Pinned, the figure has to fit under the header: past that height it scales down (a transform, nothing
  // reflows).
  useEffect(() => {
    const element = figure.current;

    if (!element || mode !== 'pinned') return () => {};

    const fit = () => {
      const room = globalThis.innerHeight - SCRUB_STICKY_TOP - FIT_MARGIN;

      element.style.setProperty('--fit', Math.max(MIN_FIT, Math.min(1, room / element.offsetHeight)).toFixed(3));
    };
    const observer = new ResizeObserver(fit);

    observer.observe(element);
    globalThis.addEventListener('resize', fit, { passive: true });

    return () => {
      observer.disconnect();
      globalThis.removeEventListener('resize', fit);
      element.style.removeProperty('--fit');
    };
  }, [figure, mode]);

  useEffect(() => {
    const clip = video.current;

    if (!clip || !mode) return () => {};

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

    const progress = (): number | null => {
      const viewport = globalThis.innerHeight;

      if (mode === 'pinned') {
        const box = track.current?.getBoundingClientRect();
        const stage = figure.current?.offsetHeight;

        return box && stage ? stickyProgress(box, stage, SCRUB_STICKY_TOP) : null;
      }

      const box = screen.current?.getBoundingClientRect();

      return box ? passProgress(box, viewport) : null;
    };

    const tick = () => {
      if (!stale) {
        unsubscribe?.();
        unsubscribe = null;

        return;
      }

      stale = false;
      const near = (track.current?.getBoundingClientRect().top ?? Infinity) < globalThis.innerHeight * LOAD_AHEAD;

      if (near && !loaded) {
        loaded = true;
        clip.preload = 'auto';
        clip.load();
      }

      const share = progress();

      if (share === null) return;

      const time = scrubTime(share, length);
      const next = sceneAt(time);

      playhead.current?.style.setProperty('--playhead', String(time / length));
      seek(time);
      setMoment((current) => (sameMoment(current, next) ? current : next));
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
    };
  }, [mode, track, figure, screen, video, playhead, length]);

  return moment;
};
