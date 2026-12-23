// The silence threshold of one recording, read from its own levels: a fixed one takes the quiet speech of a low
// recording for silence, and hears no silence at all over a loud room. Pure, over the 10 ms levels of
// filler-refine.ts (frameLevels).

/** Seconds of speech sit this many dB or less under the clip's loud speech; a pause sits further down. */
const UNDER_SPEECH = 16;
/** silencedetect compares samples, not levels: the peaks of a steady room tone reach about this far above its level. */
const ROOM_PEAKS = 16;
/** Less than this between the loud speech and the threshold, and quiet speech cannot be told from the room. */
const MIN_CLEARANCE = 10;
/** The range `trimSilence.gaps.threshold` accepts. */
const LOWEST = -90;
const HIGHEST = -10;

function percentile(sorted: readonly number[], share: number): number {
  return sorted[Math.floor((sorted.length - 1) * share)];
}

/**
 * The dBFS threshold (whole dB) that separates the pauses of a clip from its speech, or null when its speech and its
 * room tone are too close to tell apart. The same take recorded louder or quieter gets the same pauses.
 */
export function silenceThreshold(levels: readonly number[]): number | null {
  if (levels.length === 0) return null;

  const sorted = [...levels].sort((a, b) => a - b);
  const speech = percentile(sorted, 0.95);
  const room = percentile(sorted, 0.05);
  const threshold = Math.round(Math.max(speech - UNDER_SPEECH, room + ROOM_PEAKS));

  if (speech - threshold < MIN_CLEARANCE || threshold < LOWEST) return null;

  return Math.min(HIGHEST, threshold);
}
