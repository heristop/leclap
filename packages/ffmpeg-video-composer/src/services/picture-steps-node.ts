// Node-only: how much the picture of a clip changes from frame to frame, and at each join of its trimmed take
// (core/footage/soft-joins.ts). One decode of the clip at thumbnail size, read as it comes.

import type { PictureSteps } from '@/core/footage/soft-joins';
import { inBlocks, streamOutput } from '../platform/ffmpeg/stream-output-node';

const WIDTH = 160;
const HEIGHT = 90;
/** Under this mean change (of 255) a frame repeats the one before it: a 25 fps clip on a 30 fps grid. */
const REPEATED = 0.02;

function change(a: Uint8Array, b: Uint8Array): number {
  let sum = 0;

  for (let index = 0; index < a.length; index++) sum += Math.abs(a[index] - b[index]);

  return sum / a.length;
}

function median(values: number[]): number {
  const sorted = values.sort((a, b) => a - b);

  return sorted.at(Math.floor(sorted.length / 2)) ?? Number.POSITIVE_INFINITY;
}

/** The picture's own movement, and its step at each join of `legs` ([first, end) frames of each kept window). */
export async function measurePictureSteps(
  file: string,
  { legs, fps, ffmpeg }: { legs: ReadonlyArray<readonly [number, number]>; fps: number; ffmpeg?: string }
): Promise<PictureSteps> {
  const joins = legs.slice(1).map(([right], index) => ({ left: legs[index][1] - 1, right }));
  const wanted = new Set(joins.flatMap(({ left, right }) => [left, right]));
  const kept = new Map<number, Uint8Array>();
  const changes: number[] = [];
  let previous: Uint8Array | null = null;
  let frame = 0;

  const filter = `fps=${fps},scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`;
  const args = ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, '-an', '-vf', filter, '-f', 'rawvideo', '-'];

  await streamOutput(
    args,
    { ...(ffmpeg && { ffmpeg }) },
    inBlocks(WIDTH * HEIGHT, (picture) => {
      const moved = previous ? change(previous, picture) : 0;

      if (moved > REPEATED) changes.push(moved);

      if (wanted.has(frame)) kept.set(frame, picture);

      previous = picture;
      frame += 1;
    })
  );

  return {
    typical: median(changes),
    steps: joins.map(({ left, right }) => {
      const [before, after] = [kept.get(left), kept.get(right)];

      return before && after ? change(before, after) : 0;
    }),
  };
}
