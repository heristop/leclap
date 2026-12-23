// Node-only: how much the picture of a clip changes from frame to frame, and at each join of its trimmed take
// (core/footage/soft-joins.ts). One decode of the clip at thumbnail size, read as it comes.

import { pictureClock } from '@/core/audio/steady-clock';
import { MAX_ANALYSIS_SECONDS, spokenLength } from '@/core/footage/analysis-limits';
import type { PictureSteps } from '@/core/footage/soft-joins';
import { FILE_CLOCK } from '../platform/ffmpeg/file-clock-node';
import { inBlocks, streamOutput } from '../platform/ffmpeg/stream-output-node';

const WIDTH = 160;
const HEIGHT = 90;
/** Under this mean change (of 255) a frame repeats the one before it: a 25 fps clip on a 30 fps grid. */
const REPEATED = 0.02;
/** The picture of hours of 4K decodes slower than their sound. */
const DEADLINE_MS = 2 * 3600 * 1000;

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
  {
    legs,
    fps,
    ffmpeg,
    maxSeconds = MAX_ANALYSIS_SECONDS,
  }: { legs: ReadonlyArray<readonly [number, number]>; fps: number; ffmpeg?: string; maxSeconds?: number }
): Promise<PictureSteps> {
  const joins = legs.slice(1).map(([right], index) => ({ left: legs[index][1] - 1, right }));
  const steps = joins.map(() => 0);
  const lefts = new Map(joins.map(({ left }, join) => [left, join]));
  const rights = new Map(joins.map(({ right }, join) => [right, join]));
  // The last frame before a join, until the first one after it comes.
  const waiting = new Map<number, Uint8Array>();
  const changes: number[] = [];
  let previous: Uint8Array | null = null;
  let frame = 0;

  const filter = `${pictureClock(fps)},scale=${WIDTH}:${HEIGHT}:flags=area,format=gray`;
  const input = ['-hide_banner', '-nostdin', '-v', 'error', '-i', file, ...FILE_CLOCK];
  const args = [...input, '-map', '0:v:0', '-vf', filter, '-f', 'rawvideo', '-'];

  await streamOutput(
    args,
    {
      ...(ffmpeg && { ffmpeg }),
      deadlineMs: DEADLINE_MS,
      maxBytes: maxSeconds * fps * WIDTH * HEIGHT,
      tooMuch: `${file} lasts more than ${spokenLength(maxSeconds)}, the most whose picture is measured`,
    },
    inBlocks(WIDTH * HEIGHT, (picture) => {
      const moved = previous ? change(previous, picture) : 0;

      if (moved > REPEATED) changes.push(moved);

      const [ends, starts] = [lefts.get(frame), rights.get(frame)];
      const before = starts === undefined ? undefined : waiting.get(starts);

      if (ends !== undefined) waiting.set(ends, picture);

      if (starts !== undefined && before) {
        steps[starts] = change(before, picture);
        waiting.delete(starts);
      }

      previous = picture;
      frame += 1;
    })
  );

  return {
    typical: median(changes),
    steps,
  };
}
