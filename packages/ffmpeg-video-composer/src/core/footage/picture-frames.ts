import type { KeepRange } from '../types';

/**
 * The frames of each kept window, as [first, end). A crossfaded audio track cannot be padded leg by leg the way concat
 * pads one, so legs rounded to frames on their own would let the picture drift off the sound, a fraction of a frame per
 * join (150 ms over a hundred). Each leg takes the frames that bring the picture to the seconds of audio joined so far
 * instead, and starts on the frame that belongs there: never more than half a frame apart. Rounding the start of a
 * window on its own as well would add its half frame to the one of the join.
 */
export function pictureFrames(keep: readonly KeepRange[], fps: number): Array<[number, number]> {
  let joined = 0;

  return keep.map(([from, to]) => {
    const shown = Math.round(joined * fps);
    const first = Math.max(0, shown + Math.round((from - joined) * fps));
    joined += to - from;

    return [first, first + Math.round(joined * fps) - shown];
  });
}
