// Voiced spans of a mono signal: 20 ms frames whose RMS sits within 30 dB of the loudest frame (and above
// -50 dBFS), short dips bridged and clicks dropped. A coarse voice-activity map, enough to tell where
// speech starts and where it resumes after a pause. Pure and deterministic.

import { frameLevels } from '../footage/sound-levels';

/** Seconds of signal behind each level `voicedSpans` reads. */
export const SPAN_FRAME_SECONDS = 0.02;
const RELATIVE_DB = 30;
const FLOOR_DB = -50;
/** Gaps shorter than this are breaths inside a phrase, not pauses. */
const BRIDGE_SECONDS = 0.12;
/** Spans shorter than this are clicks. */
const MIN_SPAN_SECONDS = 0.06;

function voicedRuns(levels: readonly number[], threshold: number): Array<[number, number]> {
  const runs: Array<[number, number]> = [];

  for (const [index, level] of levels.entries()) {
    const last = runs.at(-1);

    if (level < threshold) continue;

    if (last?.[1] === index) last[1] = index + 1;

    if (last?.[1] !== index + 1) runs.push([index, index + 1]);
  }

  return runs;
}

function bridged(runs: Array<[number, number]>): Array<[number, number]> {
  const merged: Array<[number, number]> = [];

  for (const run of runs) {
    const last = merged.at(-1);

    if (last && (run[0] - last[1]) * SPAN_FRAME_SECONDS < BRIDGE_SECONDS) last[1] = run[1];

    if (!last || last[1] !== run[1]) merged.push([...run]);
  }

  return merged;
}

// A loop, not Math.max(...levels): an hour of audio is 180k frames, past what a spread can pass.
function loudest(levels: readonly number[]): number {
  let peak = FLOOR_DB;

  for (const level of levels) peak = Math.max(peak, level);

  return peak;
}

/** [start, end] seconds of each voiced stretch, from the level of each 20 ms of the signal. */
export function voicedSpans(levels: readonly number[]): Array<[number, number]> {
  const peak = loudest(levels);

  if (peak <= FLOOR_DB) return [];

  const threshold = Math.max(FLOOR_DB, peak - RELATIVE_DB);

  return bridged(voicedRuns(levels, threshold))
    .filter(([start, end]) => (end - start) * SPAN_FRAME_SECONDS >= MIN_SPAN_SECONDS)
    .map(([start, end]) => [
      Number((start * SPAN_FRAME_SECONDS).toFixed(3)),
      Number((end * SPAN_FRAME_SECONDS).toFixed(3)),
    ]);
}

/** The voiced stretches of a mono signal. */
export function speechSpans(samples: Float32Array, sampleRate: number): Array<[number, number]> {
  return voicedSpans(frameLevels(samples, sampleRate, SPAN_FRAME_SECONDS));
}
