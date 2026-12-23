// The loose ends of a hesitation. A voice often opens on a short pulse, a few hundredths of a second before the "um"
// itself, or closes on one. A cut that stops in the gap between the two leaves a tick alone in the silence. Pure, over
// 10 ms levels.

import type { KeepRange } from '../types';
import { WORD_BREAK } from './filler-edges';
import { FRAME_SECONDS } from './frame-seconds';
import { frameOf, peakOf } from './sound-levels';

/** Longest a loose sound and the gap next to it last, in frames. The shortest word is longer. */
const SHORT = 4;
/** A pulse of the voice is dull; the release of a "t" or a "k", which belongs to the word before, is bright (Hz). */
const DULL_HZ = 1000;
/** Fainter than this over what is heard at all (dB), it is breath: no reason to widen a cut. */
const TICK_DB = 6;

/** How bright the sound of the frames `[from, to)` is: the root mean square of its frequency (Hz). */
export type FrameTone = (from: number, to: number) => number;

export function frameTone(samples: Float32Array, sampleRate: number): FrameTone {
  const frame = Math.round(sampleRate * FRAME_SECONDS);

  // The step from one sample to the next grows with the frequency.
  return (from, to) => {
    let steps = 0;
    let energy = 1e-12;

    for (let index = Math.max(1, from * frame); index < Math.min(samples.length, to * frame); index++) {
      steps += (samples[index] - samples[index - 1]) ** 2;
      energy += samples[index] ** 2;
    }

    return (sampleRate / Math.PI) * Math.asin(Math.min(1, Math.sqrt(steps / energy) / 2));
  };
}

interface Heard {
  levels: readonly number[];
  /** Nothing is heard under this (dBFS). */
  quiet: number;
  tone?: FrameTone;
}

// Frames in a row that are heard, or are not, from `from`, `step` by `step`. Past the ends of the clip nothing is heard.
function rowLength({ levels, quiet }: Heard, from: number, step: 1 | -1, isHeard: boolean): number {
  let length = 0;

  while (length < WORD_BREAK && (levels[from + step * length] ?? -Infinity) >= quiet === isHeard) length += 1;

  return length;
}

// How many frames the edge moves away from the cut, `from` being the first frame outside it: to the far end of a loose
// sound, with a pause behind it that no word holds.
function looseLength(heard: Heard, from: number, step: 1 | -1): number {
  const fade = rowLength(heard, from, step, true);
  const gap = rowLength(heard, from + step * fade, step, false);
  const start = from + step * (fade + gap);
  const sound = rowLength(heard, start, step, true);

  if (fade > SHORT || gap > SHORT || sound === 0 || sound > SHORT) return 0;

  if (rowLength(heard, start + step * sound, step, false) < WORD_BREAK) return 0;

  const last = start + step * (sound - 1);
  const span = [Math.min(start, last), Math.max(start, last) + 1] as const;
  const isTick = peakOf(heard.levels, ...span) >= heard.quiet + TICK_DB && (heard.tone?.(...span) ?? 0) < DULL_HZ;

  // With a frame of the pause: the crossfade of the join reads a little past the edge.
  return isTick ? fade + gap + sound + 1 : 0;
}

/** Each cut with the loose sounds next to it taken in. */
export function withLooseSounds(cuts: readonly KeepRange[], heard: Heard): KeepRange[] {
  return cuts.map(([from, to]): KeepRange => {
    const before = looseLength(heard, frameOf(from) - 1, -1);
    const after = looseLength(heard, frameOf(to), 1);

    return [
      Math.round((from - before * FRAME_SECONDS) * 1000) / 1000,
      Math.round((to + after * FRAME_SECONDS) * 1000) / 1000,
    ];
  });
}
