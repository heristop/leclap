// What the pauses around a removed hesitation become when the take keeps its pauses. Cut alone, "so (0.4 s) um (0.5 s)
// we" leaves 0.9 s of nothing where the speaker never paused that long: the longer of the two stays, not their sum.

import type { KeepRange } from '../types';
import { FRAME_SECONDS } from './frame-seconds';
import { frameOf } from './sound-levels';

/** Seconds kept next to the speech on the side of the shorter pause: the end of a word fades into it. */
const SPEECH_TAIL = 0.05;

// Frames under `quiet` in a row from `from`, `step` by `step`.
function pauseLength(levels: readonly number[], from: number, step: 1 | -1, quiet: number): number {
  let length = 0;

  while ((levels[from + step * length] ?? Infinity) < quiet) length += 1;

  return length;
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

/** Each cut grown over as much pause as the shorter of the two next to it holds. */
export function closePauses(cuts: readonly KeepRange[], levels: readonly number[], quiet: number): KeepRange[] {
  const tail = frameOf(SPEECH_TAIL);

  return cuts.map(([from, to]): KeepRange => {
    const before = pauseLength(levels, frameOf(from) - 1, -1, quiet);
    const after = pauseLength(levels, frameOf(to), 1, quiet);
    const [start, end] = before < after ? [before - tail, tail] : [tail, after - tail];

    // A pause no longer than the tail of a word is not one.
    if (Math.min(before, after) <= 2 * tail) return [from, to];

    return [round(from - start * FRAME_SECONDS), round(to + end * FRAME_SECONDS)];
  });
}
