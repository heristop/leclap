import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';

/** The render's frame rate: the scrub stops one frame short of the end, where a video shows nothing. */
const SAMPLE_FPS = 24;

/** Where on the render's clock a scroll progress lands: 0 at the first frame, the last frame at 1 and past it. */
export const scrubTime = (progress: number, length: number, fps = SAMPLE_FPS): number =>
  Math.min(Math.max(progress, 0) * length, length - 1 / fps);

/** The share of the viewport, from the top, where the screen's centre starts and ends the render. */
const PASS_FROM = 0.85;
const PASS_TO = 0.15;

/**
 * Unpinned (phones, short windows), the render plays as its screen crosses the viewport: from its centre rising
 * past 85% of the viewport's height to it passing 15%, so the whole render runs while the screen is in view.
 */
export const passProgress = ({ top, height }: { top: number; height: number }, viewport: number): number => {
  const centre = top + height / 2;

  return clamp01((viewport * PASS_FROM - centre) / (viewport * (PASS_FROM - PASS_TO)));
};
