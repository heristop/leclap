// The moment of `global.cover.at` on the video, in seconds: read on the descriptor's timeline and snapped to a frame
// of the output, like the poster and the snapshot. A moment before the start is the first frame.

import { resolveSnapshotTime, snapTime } from '@/core/timing/snapshot-times';
import { videoTimeline } from '@/core/timing/video-timeline';

/** The cover time is held in memory while the picture before it plays: it stays in the first seconds. */
export const COVER_MAX_SECONDS = 10;

export function coverMoment(at: number | string | undefined, descriptor: unknown, fps: number): number | null {
  if (at === undefined) return null;

  const timeline = videoTimeline(descriptor);

  return snapTime(resolveSnapshotTime(at, descriptor, timeline), { duration: timeline.duration, fps });
}
