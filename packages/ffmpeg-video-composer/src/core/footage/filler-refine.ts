// Acoustic refinement of spoken-hesitation cuts. Whisper finds roughly where a "euh" is, but its word
// bounds are not usable as cut points (measured: ends land ~150 ms early, a third of the hesitations come
// back with no length at all). So a Whisper filler is only a hint: the cut is recomputed on the audio, as
// the voiced stretch around the hint, never crossing into the neighbouring real words' Whisper spans.
// A hint with no plausible stretch is dropped: cutting a real word costs more than keeping a "euh".
// Pure and deterministic over a short-time level array; no Node imports.

import type { KeepRange } from '../types';
import { MIN_KEEP_SECONDS } from './keep-ranges';

/** One level per this many seconds of signal. */
export const FRAME_SECONDS = 0.01;

export interface RefineParams {
  /** Seconds searched on each side of a hint for the voiced stretch. */
  search: number;
  /** Seconds kept between a cut and the neighbouring real words. */
  margin: number;
  /** Shortest voiced stretch (seconds) that counts as a hesitation. */
  minLength: number;
  /** Longest one; a longer stretch is speech, not a hesitation. */
  maxLength: number;
  /** A frame is voiced within this many dB of the loudest frame near the hint. */
  relativeDb: number;
  /** Frames quieter than this (dBFS) are never voiced. */
  floorDb: number;
  /** Dips shorter than this (seconds) stay inside the stretch. */
  bridge: number;
  /** A frame this many dB above the hint's own level is a louder word, never part of the hesitation. */
  ceilingDb: number;
  /** One side of a cut must differ from the stretch's peak by this many dB, or the join lands in running speech. */
  dipDb: number;
}

export const REFINE_DEFAULTS: RefineParams = {
  search: 0.25,
  margin: 0.03,
  minLength: 0.08,
  maxLength: 1.2,
  relativeDb: 15,
  floorDb: -55,
  bridge: 0.03,
  ceilingDb: 12,
  dipDb: 6,
};

/** The room a cut may use: between the neighbouring real words. */
export interface Room {
  from: number;
  to: number;
}

export interface Span {
  start: number;
  end: number;
}

/** Where a hesitation was heard; `context` when only its context makes it one. */
export interface Hint extends Span {
  context?: true;
  /** The words around it when they are the same one ("from, ah, from"): the word, then its repeat. */
  repeated?: readonly [Span, Span];
}

/** Short-time level (dBFS) of each 10 ms frame of a mono signal. */
export function frameLevels(samples: Float32Array, sampleRate: number): number[] {
  const frame = Math.max(1, Math.round(sampleRate * FRAME_SECONDS));
  const levels: number[] = [];

  for (let start = 0; start + frame <= samples.length; start += frame) {
    let energy = 0;

    for (let index = start; index < start + frame; index++) energy += samples[index] * samples[index];

    levels.push(10 * Math.log10(energy / frame + 1e-12));
  }

  return levels;
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

function frameOf(seconds: number): number {
  return Math.round(seconds / FRAME_SECONDS);
}

// A loop, not Math.max(...): the window is short but the habit keeps long inputs safe.
function peakOf(levels: readonly number[], from: number, to: number): number {
  let peak = Number.NEGATIVE_INFINITY;

  for (let index = Math.max(0, from); index < Math.min(levels.length, to); index++) {
    peak = Math.max(peak, levels[index]);
  }

  return peak;
}

// Voiced runs of levels[from, to) as [firstFrame, endFrame), dips of at most `bridge` frames bridged.
function voicedRuns(
  levels: readonly number[],
  window: readonly [number, number],
  limits: { threshold: number; ceiling: number },
  bridge: number
) {
  const [from, to] = window;
  const runs: Array<[number, number]> = [];

  for (let index = Math.max(0, from); index < Math.min(levels.length, to); index++) {
    if (levels[index] < limits.threshold || levels[index] > limits.ceiling) continue;

    const last = runs.at(-1);

    if (last && index - last[1] <= bridge) last[1] = index + 1;

    if (!last || last[1] !== index + 1) runs.push([index, index + 1]);
  }

  return runs;
}

// Distance in frames from the hint's middle to a run: 0 when the run holds it.
function distanceTo(run: readonly [number, number], middle: number): number {
  if (middle >= run[0] && middle < run[1]) return 0;

  return Math.min(Math.abs(run[0] - middle), Math.abs(run[1] - middle));
}

// Mean level of two frames (20 ms) just outside the run on each side; a side with no frames counts as silence.
function sideLevel(levels: readonly number[], from: number, to: number): number {
  const frames = levels.slice(Math.max(0, from), Math.max(0, to));

  return frames.length === 0 ? Number.NEGATIVE_INFINITY : frames.reduce((sum, level) => sum + level, 0) / frames.length;
}

// Quiet longer than this never happens inside one word.
const WORD_BREAK = frameOf(0.15);
// The quietest voiced frame of a word, under the loudest one around it (dB).
const WORD_DB = 22;

/**
 * Where a repeated word starts by the audio. Whisper stretches the second "from" of "from, ah, ah, from" over the last
 * "ah": a burst under half as long as the first "from", then a break no word holds, is not the word. In any other case
 * the word starts where Whisper says.
 */
function repeatStart(levels: readonly number[], [word, repeat]: readonly [Span, Span]): number {
  const from = frameOf(word.start);
  const peak = peakOf(levels, from, frameOf(repeat.end));
  const limits = { threshold: peak - WORD_DB, ceiling: Number.POSITIVE_INFINITY };
  const runs = voicedRuns(levels, [from, frameOf(repeat.end + 0.3)], limits, frameOf(0.03));
  const spoken = runs
    .filter((run) => run[0] < frameOf(word.end))
    .reduce((longest, run) => Math.max(longest, run[1] - run[0]), 0);
  const near = runs.filter((run) => run[1] > frameOf(repeat.start));
  const first = near.findIndex((run, index) => index > 0 && run[0] - near[index - 1][1] >= WORD_BREAK);
  const next = near.at(Math.max(0, first));
  const isBurst = near.slice(0, Math.max(0, first)).every((run) => run[1] - run[0] < spoken / 2);

  if (first < 1 || !next || !isBurst) return repeat.start;

  const isWord = next[1] - next[0] >= spoken / 2 && next[0] < frameOf(repeat.end);

  return isWord ? next[0] * FRAME_SECONDS : repeat.start;
}

// The bursts of one "ah, ah, ah" are closer than this.
const BURST_GAP = frameOf(0.2);

// "Ah, ah, ah" is one hesitation: the bursts of the room next to `run`. Only between a word and its repeat, where
// nothing else is said: elsewhere the burst before it may be the end of a word Whisper timed short.
function joined(runs: ReadonlyArray<[number, number]>, run: readonly [number, number]): [number, number] {
  const ordered = [...runs].sort((a, b) => a[0] - b[0]);
  const end = ordered.reduce((to, next) => (next[0] >= to && next[0] - to < BURST_GAP ? next[1] : to), run[1]);
  const start = ordered.reduceRight(
    (from, last) => (last[1] <= from && from - last[1] < BURST_GAP ? last[0] : from),
    run[0]
  );

  return [start, end];
}

// The runs with a dip between them and both edges of the room: another one is the end or the start of the word there.
function standing(
  runs: ReadonlyArray<[number, number]>,
  levels: readonly number[],
  [from, to]: readonly [number, number],
  params: RefineParams
): Array<[number, number]> {
  return runs.filter((run) => {
    const loud = peakOf(levels, run[0], run[1]) - params.dipDb;

    return (
      levels.slice(from, run[0]).some((level) => level < loud) && levels.slice(run[1], to).some((level) => level < loud)
    );
  });
}

// A sound that is a hesitation by its context only must stand apart in the audio too: quieter on both sides.
function standsApart(levels: readonly number[], run: readonly [number, number], params: RefineParams): boolean {
  const quiet = peakOf(levels, run[0], run[1]) - params.dipDb;

  return sideLevel(levels, run[0] - 2, run[0]) <= quiet && sideLevel(levels, run[1], run[1] + 2) <= quiet;
}

// A cut a listener cannot hear needs a step in level on one side to join at: with speech at the same level before
// and after the stretch the two sides cannot be told apart from the hesitation, and the join would be heard.
function hasDip(levels: readonly number[], run: readonly [number, number], params: RefineParams): boolean {
  const peak = peakOf(levels, run[0], run[1]);
  const before = sideLevel(levels, run[0] - 2, run[0]);
  const after = sideLevel(levels, run[1], run[1] + 2);

  return Math.abs(before - peak) >= params.dipDb || Math.abs(after - peak) >= params.dipDb;
}

/**
 * The cut of one hesitation hint: the voiced stretch of `levels` nearest to it within `params.search`,
 * bounded to `bounds` (the room between the neighbouring real words), or null when no stretch is a
 * plausible hesitation (nothing voiced, shorter than minLength, longer than maxLength).
 */
export function refineFillerCut(
  hint: Hint,
  levels: readonly number[],
  bounds: Room,
  params: RefineParams
): KeepRange | null {
  const from = frameOf(bounds.from);
  const to = frameOf(bounds.to);
  const middle = frameOf((hint.start + hint.end) / 2);
  const near = [frameOf(hint.start - params.search), frameOf(hint.end + params.search)] as const;
  const peak = peakOf(levels, Math.max(from, near[0]), Math.min(to, near[1]));

  if (peak <= params.floorDb) return null;

  const threshold = Math.max(params.floorDb, peak - params.relativeDb);
  // The hint's own level, within 120 ms of it: a frame far above it is a louder word the room reaches into.
  const core = peakOf(levels, frameOf(hint.start - 0.12), frameOf(hint.end + 0.12) + 1);
  const limits = { threshold, ceiling: core + params.ceilingDb };
  // A run the room cuts short while speech as loud as the run goes on past it is a neighbouring word: only a
  // last resort.
  function clipped(run: readonly [number, number]): boolean {
    const loud = peakOf(levels, run[0], run[1]) - params.dipDb;

    return (
      (run[0] <= from && from > 0 && levels[from - 1] >= loud) || (run[1] >= to && (levels[to] ?? -Infinity) >= loud)
    );
  }
  const runs = voicedRuns(levels, [from, to], limits, frameOf(params.bridge)).filter(
    (run) => run[1] > near[0] && run[0] < near[1]
  );
  // Standing runs first, then the nearest to the hint: a hint that came early lands on the "um" and not on the tail
  // of the word before it.
  const nearest = runs
    .sort(
      (a, b) =>
        Number(clipped(a)) - Number(clipped(b)) ||
        distanceTo(a, middle) - distanceTo(b, middle) ||
        b[1] - b[0] - (a[1] - a[0])
    )
    .at(0);

  if (!nearest) return null;

  const run = hint.repeated ? joined(standing(runs, levels, [from, to], params), nearest) : nearest;
  const length = (run[1] - run[0]) * FRAME_SECONDS;

  if (length < params.minLength - 1e-6 || length > params.maxLength + 1e-6) return null;

  if (!hasDip(levels, run, params)) return null;

  if (hint.context && (clipped(run) || !standsApart(levels, run, params))) return null;

  return [round(run[0] * FRAME_SECONDS), round(run[1] * FRAME_SECONDS)];
}

export interface FillerCutInput {
  /** The hesitations Whisper found (source seconds), hints only. */
  hints: readonly Hint[];
  /** The other words of the transcript: they bound every cut and are never cut. */
  real: readonly Span[];
  levels: readonly number[];
  /** Source length in seconds. */
  duration: number;
  params: RefineParams;
}

export interface FillerCutPlan {
  /** Source windows to cut, ascending, non-overlapping, consecutive hesitations merged. */
  cuts: KeepRange[];
  /**
   * Spans of the real words within MIN_KEEP_SECONDS of a cut, ascending: the only ones a keep piece can be
   * short around, so the only ones that need protecting (a long take pins a handful, not every word).
   */
  protect: KeepRange[];
  /** The hints no plausible stretch was found for. */
  dropped: Span[];
}

function roomAround(hint: Hint, real: readonly Span[], input: FillerCutInput): Room | null {
  const middle = (hint.start + hint.end) / 2;

  if (real.some((word) => word.start <= middle && middle <= word.end)) return null;

  const before = real.filter((word) => word.end <= middle).reduce((end, word) => Math.max(end, word.end), -Infinity);
  const after = real
    .filter((word) => word.start >= middle)
    .reduce((start, word) => Math.min(start, word.start), Infinity);
  const { margin } = input.params;
  const start = hint.repeated ? Math.max(after, repeatStart(input.levels, hint.repeated)) : after;

  return {
    from: Number.isFinite(before) ? before + margin : 0,
    to: Number.isFinite(start) ? start - margin : input.duration,
  };
}

// Cuts closer than this are one cut, unless a real word sits between them.
const MERGE_GAP = FRAME_SECONDS * 2;

function merged(cuts: KeepRange[], real: readonly Span[]): KeepRange[] {
  const result: KeepRange[] = [];

  for (const cut of [...cuts].sort((a, b) => a[0] - b[0])) {
    const last = result.at(-1);
    const joins =
      last !== undefined &&
      cut[0] <= last[1] + MERGE_GAP &&
      !real.some((word) => word.end > last[1] && word.start < cut[0]);

    if (last && joins) last[1] = Math.max(last[1], cut[1]);

    if (!joins) result.push([...cut]);
  }

  return result;
}

// True when the word lies within MIN_KEEP_SECONDS of a cut: the only words a short keep piece can hold.
function nearACut(word: Span, cuts: readonly KeepRange[]): boolean {
  return cuts.some(
    ([from, to]) => word.end >= from - MIN_KEEP_SECONDS - 1e-9 && word.start <= to + MIN_KEEP_SECONDS + 1e-9
  );
}

/** Turns Whisper's hesitation hints into acoustic cuts (hints that find nothing plausible are dropped). */
export function planFillerCuts(input: FillerCutInput): FillerCutPlan {
  const real = [...input.real].sort((a, b) => a.start - b.start);
  const cuts: KeepRange[] = [];
  const dropped: Span[] = [];

  for (const hint of input.hints) {
    const room = roomAround(hint, real, input);
    const cut =
      room && room.to - room.from >= input.params.minLength
        ? refineFillerCut(hint, input.levels, room, input.params)
        : null;

    if (cut) cuts.push([Math.max(0, cut[0]), Math.min(input.duration, cut[1])]);

    if (!cut) dropped.push(hint);
  }

  const result = merged(cuts, real);

  return {
    cuts: result,
    // A word timed with no length holds no audio to keep, and a pinned window must have some (also once rounded).
    protect: real
      .filter((word) => nearACut(word, result))
      .map((word): KeepRange => [round(word.start), round(word.end)])
      .filter(([from, to]) => to > from),
    dropped,
  };
}
