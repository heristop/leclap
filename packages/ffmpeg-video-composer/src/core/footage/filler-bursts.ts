// The hesitations made of several bursts: "from, ah, ah, from" around a repeated word, and the sounds that hold a
// silent stop. Pure, over 10 ms levels.

import { FRAME_SECONDS } from './frame-seconds';
import type { RefineParams } from './refine-params';
import { frameOf, peakOf, voicedRuns, type Run } from './sound-levels';
import { WORD_BREAK } from './filler-edges';

export interface Span {
  start: number;
  end: number;
}

/** Where a hesitation was heard; `context` when only its context makes it one. */
export interface Hint extends Span {
  context?: true;
  /** The hesitation may hold a silent stop: its bursts belong together. */
  bursts?: true;
  /** The words around it when they are the same one ("from, ah, from"): the word, then its repeat. */
  repeated?: readonly [Span, Span];
}

// The quietest voiced frame of a word, under the loudest one around it (dB).
const WORD_DB = 22;

/**
 * Where a repeated word starts by the audio. Whisper stretches the second "from" of "from, ah, ah, from" over the last
 * "ah": a burst under half as long as the first "from", then a break no word holds, is not the word. In any other case
 * the word starts where Whisper says.
 */
export function repeatStart(levels: readonly number[], [word, repeat]: readonly [Span, Span]): number {
  const from = frameOf(word.start);
  const peak = peakOf(levels, from, frameOf(repeat.end));
  const limits = { threshold: peak - WORD_DB };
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
// The silent stop inside one "えっと" is longer.
const STOP_GAP = frameOf(0.3);

// "Ah, ah, ah" is one hesitation: the bursts of the room next to `run`. Only between a word and its repeat, where
// nothing else is said: elsewhere the burst before it may be the end of a word Whisper timed short.
function joined(runs: readonly Run[], run: Run, gap: number): [number, number] {
  const ordered = [...runs].sort((a, b) => a[0] - b[0]);
  const end = ordered.reduce((to, next) => (next[0] >= to && next[0] - to < gap ? next[1] : to), run[1]);
  const start = ordered.reduceRight((from, last) => (last[1] <= from && from - last[1] < gap ? last[0] : from), run[0]);

  return [start, end];
}

// The runs with a dip between them and both edges of the room: another one is the end or the start of the word there.
function standing(runs: readonly Run[], levels: readonly number[], [from, to]: Run, params: RefineParams): Run[] {
  return runs.filter((run) => {
    const loud = peakOf(levels, run[0], run[1]) - params.dipDb;

    return (
      levels.slice(from, run[0]).some((level) => level < loud) && levels.slice(run[1], to).some((level) => level < loud)
    );
  });
}

// A burst this close to the edge of the room is the end of the word there.
const WORD_TAIL = frameOf(0.08);

// The runs that may belong to the same hesitation as the nearest one: all of the room around a repeated word, those up
// to the hint's end when it may hold a stop (Whisper times it from its last burst), none otherwise.
function partners(hint: Hint, from: number, runs: readonly Run[]): readonly Run[] {
  if (hint.repeated) return runs;

  if (!hint.bursts) return [];

  return runs.filter((run) => run[0] >= from + WORD_TAIL && run[0] < frameOf(hint.end));
}

/** `nearest` with the bursts of `runs` that belong to the same hesitation. */
export function wholeHesitation(
  hint: Hint,
  nearest: Run,
  { runs, levels, room }: { runs: readonly Run[]; levels: readonly number[]; room: Run },
  params: RefineParams
): Run {
  return joined(
    partners(hint, room[0], standing(runs, levels, room, params)),
    nearest,
    hint.bursts ? STOP_GAP : BURST_GAP
  );
}
