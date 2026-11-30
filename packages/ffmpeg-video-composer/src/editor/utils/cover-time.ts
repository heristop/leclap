// The moment of `global.cover.at` on the video, in seconds: read on the descriptor's timeline and snapped to a frame
// of the output, like the poster and the snapshot. A moment before the start is the first frame; one past the bound
// (the end of the video, or COVER_MAX_SECONDS) is the last frame inside it, never a refusal.

import { resolveSnapshotTime, snapTime } from '@/core/timing/snapshot-times';
import { videoTimeline } from '@/core/timing/video-timeline';

/** The cover time is held in memory while the picture before it plays: it stays in the first seconds. */
export const COVER_MAX_SECONDS = 10;

export interface CoverMoment {
  /** Where the authored time resolves, unclamped. */
  authored: number;
  /** The frame the cover uses: snapped, and inside the bound. */
  at: number;
  /** The authored time was past the bound. */
  clamped: boolean;
}

export function resolveCover(at: number | string, descriptor: unknown, fps: number): CoverMoment {
  const timeline = videoTimeline(descriptor);
  const authored = resolveSnapshotTime(at, descriptor, timeline);
  const bound = Math.min(timeline.duration, COVER_MAX_SECONDS);

  return {
    authored,
    at: snapTime(Math.min(authored, bound), { duration: timeline.duration, fps }),
    clamped: authored > bound,
  };
}

export function coverMoment(at: number | string | undefined, descriptor: unknown, fps: number): number | null {
  return at === undefined ? null : resolveCover(at, descriptor, fps).at;
}
