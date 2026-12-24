// The short-time levels of a mono signal and what the hesitation cuts read from them. Frames of 10 ms, runs of frames
// as [first, end). Pure.

import type { FramePitch } from './frame-pitch';
import { FRAME_SECONDS } from './frame-seconds';

export type Run = readonly [number, number];

/** The speech and the room levels of a clip (dBFS), with the pitch of its frames when the signal is at hand. */
export interface ClipSound {
  speech: number;
  room: number;
  pitch?: FramePitch;
}

/** Short-time level (dBFS) of each frame of a mono signal, 10 ms long unless told otherwise. */
export function frameLevels(samples: Float32Array, sampleRate: number, frameSeconds = FRAME_SECONDS): number[] {
  const frame = Math.max(1, Math.round(sampleRate * frameSeconds));
  const levels: number[] = [];

  for (let start = 0; start + frame <= samples.length; start += frame) {
    let energy = 0;

    for (let index = start; index < start + frame; index++) energy += samples[index] * samples[index];

    levels.push(10 * Math.log10(energy / frame + 1e-12));
  }

  return levels;
}

export function clipLevels(levels: readonly number[]): ClipSound {
  const sorted = [...levels].sort((a, b) => a - b);

  function at(share: number): number {
    return sorted.at(Math.floor((sorted.length - 1) * share)) ?? Number.NEGATIVE_INFINITY;
  }

  return { speech: at(0.95), room: at(0.05) };
}

export function frameOf(seconds: number): number {
  return Math.round(seconds / FRAME_SECONDS);
}

// A loop, not Math.max(...): the window is short but the habit keeps long inputs safe.
export function peakOf(levels: readonly number[], from: number, to: number): number {
  let peak = Number.NEGATIVE_INFINITY;

  for (let index = Math.max(0, from); index < Math.min(levels.length, to); index++) {
    peak = Math.max(peak, levels[index]);
  }

  return peak;
}

/** Runs of levels[from, to) between the limits, dips of at most `bridge` frames bridged. */
export function voicedRuns(
  levels: readonly number[],
  [from, to]: Run,
  limits: { threshold: number; ceiling?: number },
  bridge: number
): Array<[number, number]> {
  const { threshold, ceiling = Number.POSITIVE_INFINITY } = limits;
  const runs: Array<[number, number]> = [];

  for (let index = Math.max(0, from); index < Math.min(levels.length, to); index++) {
    if (levels[index] < threshold || levels[index] > ceiling) continue;

    const last = runs.at(-1);

    if (last && index - last[1] <= bridge) last[1] = index + 1;

    if (!last || last[1] !== index + 1) runs.push([index, index + 1]);
  }

  return runs;
}

/** Mean level of levels[from, to); no frames count as silence. */
export function meanLevel(levels: readonly number[], from: number, to: number): number {
  const frames = levels.slice(Math.max(0, from), Math.max(0, to));

  return frames.length === 0 ? Number.NEGATIVE_INFINITY : frames.reduce((sum, level) => sum + level, 0) / frames.length;
}
