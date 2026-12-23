// The edges of a hesitation by its sound. Whisper's times of the words around it are off by a tenth of a second or
// more either way, so the room they leave may cut a hesitation short, or reach into the word next to it: a sound ends
// at the dip or the pause that ends it, and each word keeps the voice of a word. Pure, over 10 ms levels.

import { FRAME_SECONDS } from './frame-seconds';
import { frameOf, peakOf, voicedRuns, type Run } from './sound-levels';

export interface NeighbourWord {
  start: number;
  end: number;
  text?: string;
}

/** A real word next to a hint; `limit` is how far (seconds) its sound may reach away from it. */
export interface Neighbour extends NeighbourWord {
  limit: number;
  /** The word past it. Whisper may start it inside this one, so the two are weighed together as well. */
  next?: NeighbourWord & { limit: number };
}

export interface EdgeParams {
  /** How far under both sides a frame must be to part two sounds (dB). */
  partDb: number;
  /** Frames an edge may move into a neighbouring word. */
  reach: number;
}

export interface EdgeLevels {
  levels: readonly number[];
  /** Voiced at or above this (dBFS). */
  voiced: number;
  /** Nothing is heard under this (dBFS). */
  quiet: number;
}

type VoicedLevels = Pick<EdgeLevels, 'levels' | 'voiced'>;

/** A word lasts at least this long per letter (seconds). */
const PER_LETTER = 0.045;
const SHORTEST_WORD = 0.05;
/** Whisper ends a word up to this many seconds before its sound does. */
export const EARLY_END = 0.15;
/** Quiet longer than this many frames never happens inside one word. */
export const WORD_BREAK = frameOf(0.15);
// Frames looked at past a dip for the sound that follows it, and inside the run for a dip next to its edge.
const AFTER_DIP = 15;
const INSIDE = 12;

// The first frame, `step` by `step` from `from`, that ends the sound: the bottom of a dip, or the first quiet frame.
function soundEnd({ levels, quiet }: EdgeLevels, from: number, step: 1 | -1, { partDb, reach }: EdgeParams) {
  let peak = levels[from];
  let lowest = from;

  for (let index = from; Math.abs(index - from) < reach; index += step) {
    if (index < 0 || index >= levels.length || levels[index] < quiet) return index;

    if (levels[index] < levels[lowest]) lowest = index;

    if (Math.min(peak, levels[index]) - levels[lowest] >= partDb) return lowest;

    if (lowest === from) peak = Math.max(peak, levels[index]);
  }

  return null;
}

/** The shortest a word can be spoken (seconds). */
export function shortest(word: NeighbourWord): number {
  const letters = (word.text ?? '').replace(/[^\p{L}\p{N}]/gu, '').length;

  return Math.max(SHORTEST_WORD, PER_LETTER * letters);
}

/** Whether `[from, to)` holds enough voice for `words`. */
function holdsWords({ levels, voiced }: VoicedLevels, [from, to]: Run, words: readonly NeighbourWord[]): boolean {
  const frames = levels.slice(Math.max(0, from), Math.max(0, to)).filter((level) => level >= voiced).length;

  return frames * FRAME_SECONDS >= words.reduce((sum, word) => sum + shortest(word), 0) - 1e-9;
}

// The frame of a dip within a few frames of the edge `first`, looking into the run.
function dipInside(levels: readonly number[], first: number, inward: 1 | -1, partDb: number): number | null {
  const frames = Array.from({ length: INSIDE }, (_, offset) => first + inward * offset);
  const lowest = frames.reduce((low, index) => ((levels[index] ?? Infinity) < levels[low] ? index : low), first);
  const [outer, inner] =
    inward === 1
      ? [peakOf(levels, first - AFTER_DIP, lowest), peakOf(levels, lowest + 1, lowest + 1 + AFTER_DIP)]
      : [peakOf(levels, lowest + 1, first + 1 + AFTER_DIP), peakOf(levels, lowest - AFTER_DIP, lowest)];

  return Math.min(outer, inner) - levels[lowest] >= partDb ? lowest : null;
}

/**
 * Where a run that starts or stops at `edge` for want of room really does. `inward` is the way into the run. The edge
 * moves in to a dip next to it (the room reached into the word), else out to the end of the sound, as long as enough
 * voice is left there for the word: "doc|tor" is not a word and a hesitation.
 */
export function moveEdge(
  sound: EdgeLevels,
  run: Run,
  inward: 1 | -1,
  word: Neighbour | undefined,
  params: EdgeParams
): number {
  const starts = inward === 1;
  const [edge, first] = starts ? [run[0], run[0]] : [run[1], run[1] - 1];
  const dip = dipInside(sound.levels, first, inward, params.partDb);

  if (dip !== null) return starts ? dip : dip + 1;

  const end = soundEnd(sound, first, starts ? -1 : 1, params);

  if (end === null) return edge;

  const moved = starts ? end + 1 : end;

  if (!word) return moved;

  const limit = frameOf(word.limit);

  return holdsWords(sound, starts ? [limit, moved] : [moved, limit], [word]) ? moved : edge;
}

// Whisper times the word inside the run.
function isWithin(run: Run, word: NeighbourWord): boolean {
  return frameOf(word.start) >= run[0] && frameOf(word.end) <= run[1];
}

// Quiet between the run and the word: the run is no part of it.
function standsOff({ levels, voiced }: VoicedLevels, [from, to]: Run, side: 'left' | 'right'): boolean {
  const near: Run = side === 'left' ? [from - WORD_BREAK, from] : [to, to + WORD_BREAK];

  return peakOf(levels, ...near) < voiced;
}

// Whether a cut of `run` leaves the voice of a word to the one before it.
function keepsBefore(sound: VoicedLevels, run: Run, word: Neighbour | undefined): boolean {
  if (!word || (!isWithin(run, word) && standsOff(sound, run, 'left'))) return true;

  return holdsWords(sound, [frameOf(word.limit), run[0]], [word]);
}

// The same for the word after it. Whisper may start the next word too early, inside this one: the two are then weighed
// together, unless the word itself is timed in the run and has to be found right after it.
function keepsAfter(sound: VoicedLevels, run: Run, word: Neighbour | undefined): boolean {
  if (!word) return true;

  if (isWithin(run, word)) return holdsWords(sound, [run[1], frameOf(word.limit - EARLY_END)], [word]);

  if (standsOff(sound, run, 'right') || holdsWords(sound, [run[1], frameOf(word.limit)], [word])) return true;

  return word.next !== undefined && holdsWords(sound, [run[1], frameOf(word.next.limit)], [word, word.next]);
}

/** Whether a cut leaves each neighbour the voice of a word: what is left of "doctor" without "tor" is none. */
export function leavesWords(
  run: Run,
  { before, after }: { before?: Neighbour; after?: Neighbour },
  sound: VoicedLevels
): boolean {
  return keepsBefore(sound, run, before) && keepsAfter(sound, run, after);
}

// The run without the frames at its ends that are not voiced: the pause a dip leaves there.
function trimmed({ levels, voiced }: VoicedLevels, [from, to]: Run): [number, number] {
  let [start, end] = [from, to];

  while (start < end && levels[start] < voiced) start += 1;

  while (end > start && levels[end - 1] < voiced) end -= 1;

  return [start, end];
}

// A stretch parted at each dip at least `partDb` under the sound on both sides of it.
function partedAtDips([from, to]: Run, { levels, quiet }: EdgeLevels, partDb: number): Run[] {
  const parts: Run[] = [];
  let start = from;
  let peak = from;
  let lowest = -1;

  for (let index = from; index < to; index++) {
    // A gap the stretch bridges parts nothing.
    if (levels[index] < quiet) continue;

    if (lowest >= 0 && Math.min(levels[peak], levels[index]) - levels[lowest] >= partDb) {
      parts.push([start, lowest]);
      start = lowest + 1;
      peak = index;
      lowest = -1;
    }

    if (levels[index] < levels[peak] && (lowest < 0 || levels[index] < levels[lowest])) lowest = index;

    if (levels[index] > levels[peak]) {
      peak = index;
      lowest = -1;
    }
  }

  return [...parts, [start, to]];
}

/**
 * The separate sounds of `window`: parted by quiet longer than `bridge` frames, or by a dip at least `partDb` under the
 * sound on both sides. The edges are where each one stops being heard.
 */
export function separateSounds(
  sound: EdgeLevels,
  window: Run,
  { partDb, bridge }: { partDb: number; bridge: number }
): Array<[number, number]> {
  return voicedRuns(sound.levels, window, { threshold: sound.quiet }, bridge)
    .flatMap((stretch) => partedAtDips(stretch, sound, partDb))
    .map((run) => trimmed(sound, run))
    .filter(([from, to]) => to > from);
}
