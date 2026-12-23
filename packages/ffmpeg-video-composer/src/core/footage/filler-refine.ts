// Acoustic refinement of spoken-hesitation cuts. Whisper finds roughly where a "euh" is, but its word
// bounds are not usable as cut points (measured: ends land ~150 ms early, a third of the hesitations come
// back with no length at all). So a Whisper filler is only a hint: the cut is recomputed on the audio, as
// the separate voiced sound next to the hint, and leaves each neighbouring real word the voice of a word.
// A hint with no plausible sound is dropped: cutting a real word costs more than keeping a "euh".
// Pure and deterministic over a short-time level array; no Node imports.

import type { KeepRange } from '../types';
import { repeatStart, wholeHesitation, type Hint, type Span } from './filler-bursts';
import {
  EARLY_END,
  leavesWords,
  moveEdge,
  separateSounds,
  shortest,
  type EdgeLevels,
  type Neighbour,
  type NeighbourWord,
} from './filler-edges';
import type { FramePitch } from './frame-pitch';
import { FRAME_SECONDS } from './frame-seconds';
import { MIN_KEEP_SECONDS } from './keep-ranges';
import { withLooseSounds, type FrameTone } from './loose-sounds';
import type { RefineParams } from './refine-params';
import { clipLevels, frameOf, meanLevel, peakOf, voicedRuns, type ClipSound, type Run } from './sound-levels';

export type { Hint, Span };

/** The room a cut may use: between the neighbouring real words, when they are known. */
export interface Room {
  from: number;
  to: number;
  before?: Neighbour;
  after?: Neighbour;
}

// One hint, and what is heard around it.
interface Search {
  hint: Hint;
  room: Room;
  params: RefineParams;
  /** The levels, `voiced` at the speech of the clip. */
  sound: EdgeLevels;
  pitch?: FramePitch;
  /** A frame above this (dBFS) is a louder word, never part of the hesitation. */
  ceiling: number;
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

// Distance in frames from the hint's middle to a run: 0 when the run holds it.
function distanceTo(run: Run, middle: number): number {
  if (middle >= run[0] && middle < run[1]) return 0;

  return Math.min(Math.abs(run[0] - middle), Math.abs(run[1] - middle));
}

// A sound that is a hesitation by its context only must stand apart in the audio too: quieter on both sides.
function standsApart(levels: readonly number[], run: Run, params: RefineParams): boolean {
  const quiet = peakOf(levels, run[0], run[1]) - params.dipDb;

  return meanLevel(levels, run[0] - 2, run[0]) <= quiet && meanLevel(levels, run[1], run[1] + 2) <= quiet;
}

// A cut a listener cannot hear needs a step in level on one side to join at: with speech at the same level before
// and after the stretch the two sides cannot be told apart from the hesitation, and the join would be heard. A louder
// side counts: it is how a soft "uh" between two words stands out. Asking for a step on both sides was measured on real
// takes: it loses hesitations and spares no word.
function hasDip(levels: readonly number[], run: Run, params: RefineParams): boolean {
  const peak = peakOf(levels, run[0], run[1]);
  const before = meanLevel(levels, run[0] - 2, run[0]);
  const after = meanLevel(levels, run[1], run[1] + 2);

  return Math.abs(before - peak) >= params.dipDb || Math.abs(after - peak) >= params.dipDb;
}

// Under this many dB over the room tone nothing is heard any more.
const HEARD_DB = 8;

/** The levels of a clip (dBFS) at which a sound is a voice, and under which nothing is heard. */
export function hearing(clip: ClipSound, params: RefineParams): { voiced: number; quiet: number } {
  const voiced = Math.max(params.floorDb, clip.speech - params.speechDb);

  return { voiced, quiet: Math.min(voiced, Math.max(params.floorDb, clip.room + HEARD_DB)) };
}

// The run with both edges at the end of its sound. An edge inside the room stops at the first quiet frame or dip; one
// the room cut short may move into the word next to it (moveEdge), when its place is known.
function settled(run: Run, voiced: number, { room, sound, params }: Search): Run {
  const quiet = Math.min(voiced, sound.quiet);
  const edges = { partDb: params.partDb, reach: frameOf(params.reach) };
  const start = moveEdge({ ...sound, voiced, quiet }, run, 1, room.before, edges);
  const end = moveEdge({ ...sound, voiced, quiet }, run, -1, room.after, edges);
  const from = room.before ? start : Math.max(start, frameOf(room.from));
  const to = room.after ? end : Math.min(end, frameOf(room.to));

  return to > from ? [from, to] : run;
}

// Most of a hesitation has a pitch: a hiss, a breath or a click has none.
function isHeld(run: Run, { pitch, params }: Search): boolean {
  if (!pitch) return true;

  const pitched = Array.from({ length: run[1] - run[0] }, (_, offset) => pitch(run[0] + offset)).filter(Boolean).length;

  return pitched >= Math.max(frameOf(params.minLength) - 1, (run[1] - run[0]) * params.pitchedShare);
}

// 0 for a sound that lies between the words as Whisper times them, 1 across the edge of one, 2 inside one.
function intrusion(run: Run, { from, to }: Room): 0 | 1 | 2 {
  const inside = Math.min(run[1], frameOf(to)) - Math.max(run[0], frameOf(from));
  const share = inside / (run[1] - run[0]);

  if (share >= 0.8) return 0;

  return share >= 0.5 ? 1 : 2;
}

// The hint lies on a voice, and the run is another sound: what is heard at the hint was refused, so nothing is cut there.
function passesOver(run: Run, { hint, sound: { levels, voiced }, pitch }: Search): boolean {
  const [from, to] = [frameOf(hint.start), frameOf(hint.end)];
  const frames = Array.from({ length: to - from }, (_, offset) => from + offset);
  const voice = frames.filter((frame) => levels[frame] >= voiced && (!pitch || pitch(frame) > 0)).length;

  return voice > frames.length / 2 && (run[0] >= to || run[1] <= from);
}

// Whether a separate sound can be the hesitation of the hint.
function isCandidate(run: Run, search: Search): boolean {
  const { hint, room, params, sound, ceiling } = search;
  const { levels } = sound;
  const length = run[1] - run[0];

  if (length < frameOf(params.minLength) || length > frameOf(params.maxLength)) return false;

  if (peakOf(levels, run[0], run[1]) > ceiling || !isHeld(run, search) || !hasDip(levels, run, params)) return false;

  if (hint.context && (intrusion(run, room) > 0 || !standsApart(levels, run, params))) return false;

  return leavesWords(run, room, sound);
}

// The separate sound of the hint: the nearest one between its neighbours that leaves each of them the voice of a word,
// those of the room first. Whisper may time a word over the hesitation next to it, so the words' own times are searched.
function separateSound(search: Search): Run | null {
  const { hint, room, params, sound } = search;
  const window: Run = [frameOf(room.before?.limit ?? room.from), frameOf(room.after?.limit ?? room.to)];
  const [start, end] = [frameOf(hint.start), frameOf(hint.end)];

  function away(run: Run): number {
    return Math.max(0, run[0] - end, start - run[1]);
  }

  return (
    separateSounds(sound, window, { partDb: params.partDb, bridge: frameOf(params.bridge) })
      .filter((run) => away(run) <= frameOf(params.search) && !passesOver(run, search) && isCandidate(run, search))
      .sort((a, b) => intrusion(a, room) - intrusion(b, room) || away(a) - away(b) || b[1] - b[0] - (a[1] - a[0]))
      .at(0) ?? null
  );
}

// A run the room cuts short while speech as loud as the run goes on past it is a neighbouring word: only a last resort.
function clipped({ sound, params }: Search, run: Run, [from, to]: Run): boolean {
  const { levels } = sound;
  const loud = peakOf(levels, run[0], run[1]) - params.dipDb;

  return (
    (run[0] <= from && from > 0 && levels[from - 1] >= loud) || (run[1] >= to && (levels[to] ?? -Infinity) >= loud)
  );
}

// Whether the run found between the neighbours can be cut without a listener hearing the join, or missing a word.
function isPlausible(run: Run, window: Run, search: Search): boolean {
  const { hint, room, params, sound } = search;
  const { levels } = sound;
  const length = (run[1] - run[0]) * FRAME_SECONDS;

  if (length < params.minLength - 1e-6 || length > params.maxLength + 1e-6) return false;

  if (!hasDip(levels, run, params)) return false;

  if (hint.context && (clipped(search, run, window) || !standsApart(levels, run, params))) return false;

  return isSeveral(hint) || leavesWords(run, room, sound);
}

function isSeveral(hint: Hint): boolean {
  return Boolean(hint.repeated ?? hint.bursts);
}

// The voiced run nearest to the hint in the room between its neighbours, for a hesitation that runs into one of them
// or is made of several bursts.
function nearestRun(search: Search): Run | null {
  const { hint, room, params, sound, ceiling } = search;
  const { levels, voiced } = sound;
  const window: Run = [frameOf(room.from), frameOf(room.to)];
  const middle = frameOf((hint.start + hint.end) / 2);
  const near: Run = [frameOf(hint.start - params.search), frameOf(hint.end + params.search)];
  const peak = peakOf(levels, Math.max(window[0], near[0]), Math.min(window[1], near[1]));

  if (peak <= voiced) return null;

  const threshold = Math.max(voiced, peak - params.relativeDb);
  const runs = voicedRuns(levels, window, { threshold, ceiling }, frameOf(params.bridge)).filter(
    (run) => run[1] > near[0] && run[0] < near[1]
  );
  // Standing runs first, then the nearest to the hint: a hint that came early lands on the "um" and not on the tail
  // of the word before it.
  const nearest = runs
    .sort(
      (a, b) =>
        Number(clipped(search, a, window)) - Number(clipped(search, b, window)) ||
        distanceTo(a, middle) - distanceTo(b, middle) ||
        b[1] - b[0] - (a[1] - a[0])
    )
    .at(0);

  if (!nearest || passesOver(nearest, search)) return null;

  const run = isSeveral(hint)
    ? wholeHesitation(hint, nearest, { runs, levels, room: window }, params)
    : settled(nearest, threshold, search);

  return isPlausible(run, window, search) ? run : null;
}

/**
 * The cut of one hesitation hint: the separate voiced sound nearest to it within `params.search`, or the voiced
 * stretch of the room between the neighbouring real words; null when nothing there is a plausible hesitation.
 */
export function refineFillerCut(
  hint: Hint,
  levels: readonly number[],
  room: Room,
  params: RefineParams,
  clip: ClipSound = clipLevels(levels)
): KeepRange | null {
  const { voiced, quiet } = hearing(clip, params);
  // The hint's own level, within 120 ms of it. A hint Whisper put on a pause has none.
  const core = peakOf(levels, frameOf(hint.start - 0.12), frameOf(hint.end + 0.12) + 1);
  const search: Search = {
    hint,
    room,
    params,
    sound: { levels, voiced, quiet },
    ...(clip.pitch && { pitch: clip.pitch }),
    ceiling: core > voiced ? core + params.ceilingDb : Number.POSITIVE_INFINITY,
  };
  const run = (isSeveral(hint) ? null : separateSound(search)) ?? nearestRun(search);

  return run && [round(run[0] * FRAME_SECONDS), round(run[1] * FRAME_SECONDS)];
}

export interface FillerCutInput {
  /** The hesitations Whisper found (source seconds), hints only. */
  hints: readonly Hint[];
  /** The other words of the transcript: they bound every cut and are never cut. */
  real: readonly NeighbourWord[];
  levels: readonly number[];
  /** The pitch of the same frames (`framePitch`); without it a hiss as loud as a voice counts as one. */
  pitch?: FramePitch;
  /** How bright the same frames are (`frameTone`); without it every short sound next to a cut counts as the voice's. */
  tone?: FrameTone;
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

// From where the sound of a word is looked for: its own start, or the end of the word before when it is timed with no
// length to speak of.
function soundStart(word: NeighbourWord, earlierEnd = 0): number {
  return word.end - word.start >= shortest(word) ? word.start : Math.min(word.start, earlierEnd);
}

// The room before the hint: from the end of the last word there, or from the start of the clip.
function roomBefore(words: readonly NeighbourWord[], margin: number): Pick<Room, 'from' | 'before'> {
  const word = words.at(-1);

  if (!word) return { from: 0 };

  const end = words.reduce((latest, each) => Math.max(latest, each.end), word.end);

  return { from: end + margin, before: { ...word, limit: soundStart(word, words.at(-2)?.end) } };
}

// The room after the hint: to the next word, or to the end of the clip.
function roomAfter(
  words: readonly NeighbourWord[],
  { hint, input }: { hint: Hint; input: FillerCutInput }
): Pick<Room, 'to' | 'after'> {
  const word = words.at(0);
  const repeat = hint.repeated ? repeatStart(input.levels, hint.repeated) : Number.NEGATIVE_INFINITY;

  if (!word) return { to: input.duration };

  function limitOf(index: number): number {
    return Math.max(words[index].end, words.at(index + 1)?.start ?? input.duration) + EARLY_END;
  }

  const next = words.at(1);

  return {
    to: Math.max(word.start, repeat) - input.params.margin,
    after: { ...word, limit: limitOf(0), ...(next && { next: { ...next, limit: limitOf(1) } }) },
  };
}

function roomAround(hint: Hint, real: readonly NeighbourWord[], input: FillerCutInput): Room | null {
  const middle = (hint.start + hint.end) / 2;

  if (real.some((word) => word.start <= middle && middle <= word.end)) return null;

  return {
    ...roomBefore(
      real.filter((word) => word.end <= middle),
      input.params.margin
    ),
    ...roomAfter(
      real.filter((word) => word.start >= middle),
      { hint, input }
    ),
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
  const clip = { ...clipLevels(input.levels), ...(input.pitch && { pitch: input.pitch }) };

  for (const hint of input.hints) {
    const room = roomAround(hint, real, input);
    const cut =
      room && room.to - room.from >= input.params.minLength
        ? refineFillerCut(hint, input.levels, room, input.params, clip)
        : null;

    if (cut) cuts.push(cut);

    if (!cut) dropped.push(hint);
  }

  const { quiet } = hearing(clip, input.params);
  const whole = withLooseSounds(cuts, { levels: input.levels, quiet, ...(input.tone && { tone: input.tone }) });
  const result = merged(
    whole.map(([from, to]): KeepRange => [Math.max(0, from), Math.min(input.duration, to)]),
    real
  );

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
