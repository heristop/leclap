// Pitch of a mono signal, frame by frame: a hesitation is a held vowel or hum, so a hiss ("s"), a breath or room noise
// as loud as one is told apart by having none. Normalised autocorrelation over the range of a speaking voice. Pure.

import { FRAME_SECONDS } from './frame-seconds';

const LOWEST_HZ = 70;
const HIGHEST_HZ = 350;
const WINDOW_SECONDS = 0.03;
/** Signals that repeat this well have a pitch (1 is a perfect repeat). */
const PITCHED = 0.6;
/** Shares of the best repeat that count as equally good. */
const AS_GOOD = 0.9;
// Every other sample is enough for a correlation at these pitches.
const STRIDE = 2;

/** The pitch (Hz) of each 10 ms frame, 0 without one. Computed when asked for, once per frame. */
export type FramePitch = (frame: number) => number;

function correlation(samples: Float32Array, from: number, length: number, lag: number): number {
  let shared = 0;
  let here = 1e-12;
  let there = 1e-12;

  for (let index = from; index < from + length; index += STRIDE) {
    const a = samples[index];
    const b = samples[index + lag];
    shared += a * b;
    here += a * a;
    there += b * b;
  }

  return shared / Math.sqrt(here * there);
}

export function framePitch(samples: Float32Array, sampleRate: number): FramePitch {
  const known = new Map<number, number>();
  const frame = Math.round(sampleRate * FRAME_SECONDS);
  const length = Math.round(sampleRate * WINDOW_SECONDS);
  const shortest = Math.floor(sampleRate / HIGHEST_HZ);
  const longest = Math.ceil(sampleRate / LOWEST_HZ);

  function measure(index: number): number {
    const from = Math.round(index * frame + frame / 2 - length / 2);

    if (from < 0 || from + length + longest >= samples.length) return 0;

    const scores = Array.from({ length: longest - shortest + 1 }, (_, offset) =>
      correlation(samples, from, length, shortest + offset)
    );
    const best = Math.max(...scores);

    if (best < PITCHED) return 0;

    // A signal repeats at every multiple of its period too: the first repeat that is as good, at the top of its peak.
    const near = scores.findIndex((score) => score >= best * AS_GOOD);
    const next = scores.findIndex((score, offset) => offset >= near && score > (scores[offset + 1] ?? -1));

    return sampleRate / (shortest + next);
  }

  return (index) => {
    const cached = known.get(index);

    if (cached !== undefined) return cached;

    const pitch = measure(index);
    known.set(index, pitch);

    return pitch;
  };
}
