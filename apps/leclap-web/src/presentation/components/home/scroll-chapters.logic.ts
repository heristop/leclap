import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import type { Notch } from './stage-timeline.logic';

// The phone tour's scroll maths, pure so the mapping is tested once: a track of equal rows, one per chapter,
// scrolls behind the pinned stage, and the chapter whose row is crossing the reading line is the one on show.

/**
 * The reading line, as a fraction of the viewport from its top: a chapter turns active as its row's top rises
 * past it. The render screen starts its count from the same line (render-screen.logic.ts, pinnedTrack).
 */
export const READING_LINE = 0.6;

/** How far into a chapter a press on the timeline lands, as a share of its row: clearly inside it. */
const SEEK_INSET = 0.06;

/** The share of the track that has crossed the reading line, 0..1. */
export const chapterProgress = ({ top, height }: { top: number; height: number }, viewport: number): number => {
  if (height <= 0) return 1;

  return clamp01((READING_LINE * viewport - top) / height);
};

/** The chapter a progress is in, of `count` equal ones; the first for a progress it cannot read. */
export const chapterAt = (progress: number, count: number): number => {
  if (Number.isNaN(progress) || count <= 0) return 0;

  return Math.min(count - 1, Math.max(0, Math.floor(progress * count)));
};

/** The page scroll that puts a chapter on show, just past its start. `track.top` is measured from the page's top. */
export const chapterScrollTop = (
  index: number,
  count: number,
  track: { top: number; height: number },
  viewport: number
): number => {
  const start = ((index + SEEK_INSET) / Math.max(1, count)) * track.height;

  return Math.max(0, Math.round(track.top + start - READING_LINE * viewport));
};

/** The chapters as the stage timeline's notches (stage-timeline.tsx): equal segments, named by their titles. */
export const chapterNotches = (chapters: readonly { key: string; title: string }[]): Notch[] =>
  chapters.map(({ key, title }, index) => ({ id: key, at: index / chapters.length, label: title }));
