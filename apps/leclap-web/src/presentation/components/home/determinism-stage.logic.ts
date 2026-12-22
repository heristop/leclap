// The template stage's script: a guided tour of one real template, your-clip.json. Each beat lights one part of the
// file and the frame shows what that part produces: the intro card, the transition, the clip, the three bars of the
// lower third, the logo, the music, the outro card; then someone else filmed under the same brand, one brand value
// changed, and the same inputs rendered again. Every number the stage plays is here, pure, so a progress (the
// scroll's, a notch's, a restored position's) always maps to one whole state.
import { clamp01 } from '@/presentation/components/kinetic/gradient-meter.logic';
import { FOCUS as PUSH_IN, REGIONS } from './determinism-regions';
import { STILL_TIME, type FieldName } from './determinism-runs.logic';
import type { StageWindow } from './scroll-progress.logic';

export type Beat =
  | 'intro'
  | 'transition'
  | 'clip'
  | 'name'
  | 'role'
  | 'accent'
  | 'logo'
  | 'music'
  | 'outro'
  | 'inputs'
  | 'change'
  | 'again';
/** The part of the frame a beat brackets. */
export type RegionName = 'frame' | 'name' | 'role' | 'accent' | 'intro' | 'outro' | 'logo';
export type RunNumber = 1 | 2 | 3;

export const BEATS: readonly Beat[] = [
  'intro',
  'transition',
  'clip',
  'name',
  'role',
  'accent',
  'logo',
  'music',
  'outro',
  'inputs',
  'change',
  'again',
];

/** Where each beat starts on the stage's progress; the next one's start is its end, the last ends at 1. */
const STARTS: Record<Beat, number> = {
  intro: 0,
  transition: 0.08,
  clip: 0.16,
  name: 0.24,
  role: 0.33,
  accent: 0.41,
  logo: 0.49,
  music: 0.57,
  outro: 0.65,
  inputs: 0.73,
  change: 0.83,
  again: 0.92,
};

export const beatWindow = (beat: Beat): StageWindow => {
  const index = BEATS.indexOf(beat);
  const next = BEATS.at(index + 1);

  return { from: STARTS[beat], to: next ? STARTS[next] : 1 };
};

/** The beat a progress falls in; below 0 and NaN give the first, past 1 the last. */
export const beatAt = (progress: number): Beat => {
  const p = clamp01(Number.isNaN(progress) ? 0 : progress);

  return BEATS.findLast((beat) => STARTS[beat] <= p) ?? 'intro';
};

export interface StageState {
  beat: Beat;
  /** The render on show. */
  run: RunNumber;
  /** What the brackets hold, and what the frame pushes in on. */
  region: RegionName;
  /** How far the wipe from run 2 to run 3 has crossed the frame, 0..1. */
  wipe: number;
  /** Whether the stage states the repeat. */
  again: boolean;
}

const RUN: Record<Beat, RunNumber> = {
  intro: 1,
  transition: 1,
  clip: 1,
  name: 1,
  role: 1,
  accent: 1,
  logo: 1,
  music: 1,
  outro: 1,
  inputs: 2,
  change: 3,
  again: 3,
};

const REGION: Record<Beat, RegionName> = {
  intro: 'intro',
  transition: 'frame',
  clip: 'frame',
  name: 'name',
  role: 'role',
  accent: 'accent',
  logo: 'logo',
  music: 'frame',
  outro: 'outro',
  inputs: 'frame',
  change: 'accent',
  again: 'frame',
};

/** The wipe crosses the frame over the middle 60% of the change. */
const WIPE_FROM = 0.2;
const WIPE_SPAN = 0.6;

const wipeAt = (beat: Beat, progress: number) => {
  if (beat === 'again') return 1;

  if (beat !== 'change') return 0;

  const { from, to } = beatWindow('change');

  return clamp01(((progress - from) / (to - from) - WIPE_FROM) / WIPE_SPAN);
};

export const stageAt = (progress: number): StageState => {
  const beat = beatAt(progress);

  return { beat, run: RUN[beat], region: REGION[beat], wipe: wipeAt(beat, progress), again: beat === 'again' };
};

/** The beat that shows what a field draws: the show's name opens the video on the intro card, the speaker's line
 * is the subtitles of the voice beat. */
export const beatForField = (field: FieldName): Beat => {
  if (field === 'show') return 'intro';

  if (field === 'line') return 'music';

  return field;
};

/** The beat that first shows a run. */
export const beatForRun = (run: RunNumber): Beat => BEATS.find((beat) => RUN[beat] === run) ?? 'intro';

/** A beat's midpoint: where a press on it lands the stage. */
export const beatMid = (beat: Beat): number => {
  const { from, to } = beatWindow(beat);

  return (from + to) / 2;
};

/** The bars push in (determinism-regions.ts FOCUS, which keeps the face in frame); nothing else does. */
const PUSHED: ReadonlySet<RegionName> = new Set(['name', 'role', 'accent']);
const zoomFor = (state: StageState) => (PUSHED.has(state.region) ? PUSH_IN.zoom : 1);

const fixed = (value: number) => value.toFixed(4);

/** A state as the stylesheet reads it: --zoom from --ox/--oy, the brackets' --bx, --by, --bw, --bh, and --wipe. */
export const stageVars = (state: StageState): Record<string, string> => {
  const { x, y, w, h } = REGIONS[state.run][state.region];

  return {
    '--zoom': String(zoomFor(state)),
    '--ox': fixed(PUSH_IN.x),
    '--oy': fixed(PUSH_IN.y),
    '--bx': fixed(x),
    '--by': fixed(y),
    '--bw': fixed(w),
    '--bh': fixed(h),
    '--wipe': fixed(state.wipe),
  };
};

/** The share of a beat its travel from the last beat's state takes; the rest holds. */
const TRAVEL = 0.4;
/** The share of the name beat run 1's lower third takes to play in: the frame pushes in once the bar has landed. */
const LAND = 0.3;
/** The share of new inputs the swap takes: run 2 fades in and the new clip flies into the frame. */
const SWAP = 0.25;
/** The landing's scroll curve, --ease-scroll (cubic-bezier(0.33, 1, 0.68, 1)), as the ease-out cubic it draws. */
const easeScroll = (t: number) => 1 - (1 - t) ** 3;
const mix = (from: number, to: number, t: number) => from + (to - from) * t;

/** The share of the swap the new clip takes to fly in and cover the frame; run 2 then takes over under it. */
const COVERED = 0.75;
const HANDOFF = 0.15;

/** Run 2's opacity over run 1: hidden while the new clip flies in and covers the frame (no double exposure),
 * then faded in under it, and kept under run 3 after. */
const run2Opacity = (beat: Beat, swap: number) => {
  if (beat === 'inputs') return clamp01((swap - COVERED) / HANDOFF);

  return RUN[beat] === 1 ? 0 : 1;
};

const swapAt = (beat: Beat, p: number) => {
  if (beat !== 'inputs') return RUN[beat] === 1 ? 0 : 1;

  const { from, to } = beatWindow('inputs');

  // Linear: the stylesheet eases the flight itself, and run 2's handoff waits for the clip to cover the frame.
  return clamp01((p - from) / ((to - from) * SWAP));
};

/**
 * The stage at any progress, as custom properties: each beat travels from the last beat's state to its own over
 * the first part of its window, on the scroll's curve, then holds, so the brackets and the push-in move as one
 * object, both ways, and the frame leaves along the path it came. Adds --run2 (run 2's opacity) and --swap, the
 * person swap's progress on new inputs (0 before it, 1 after), which flies the new clip into the frame.
 */
export const stageFrame = (progress: number): Record<string, string> => {
  const state = stageAt(progress);
  const index = BEATS.indexOf(state.beat);
  const { from, to } = beatWindow(state.beat);
  const p = clamp01(Number.isNaN(progress) ? 0 : progress);
  const start = from + (state.beat === 'name' ? (to - from) * LAND : 0);
  const t = easeScroll(clamp01((p - start) / ((to - from) * TRAVEL)));
  const target = stageVars(state);
  const previous = index > 0 ? stageVars(stageAt(beatMid(BEATS[index - 1]))) : target;
  const blended = Object.fromEntries(
    (['--zoom', '--bx', '--by', '--bw', '--bh'] as const).map((key) => [
      key,
      fixed(mix(Number(previous[key]), Number(target[key]), t)),
    ])
  );
  const swap = swapAt(state.beat, p);

  return { ...target, ...blended, '--run2': fixed(run2Opacity(state.beat, swap)), '--swap': fixed(swap) };
};

/** A render's clock against the stage's progress: points [progress, seconds], held before the first and after the last. */
type Keys = readonly (readonly [number, number])[];

const share = (beat: Beat, part: number) => {
  const { from, to } = beatWindow(beat);

  return from + (to - from) * part;
};

/** The intro card's title is showing (the card is bare ink before it); it has landed; the cross-fade into the clip is over; the outro card's lines have landed. */
const INTRO_SHOWN = 0.6;
const INTRO_LANDED = 1;
const CLIP_ALONE = 1.7;
const OUTRO_LANDED = 5.6;

const KEYS: Record<1 | 2, Keys> = {
  1: [
    [share('intro', 0), INTRO_SHOWN],
    [share('intro', 0.4), INTRO_LANDED],
    [share('transition', 0), INTRO_LANDED],
    [share('transition', 0.6), CLIP_ALONE],
    [share('name', 0), CLIP_ALONE],
    [share('name', LAND), STILL_TIME],
    [share('outro', 0), STILL_TIME],
    [share('outro', 0.45), OUTRO_LANDED],
    // A cut, not a scrub: as the swap begins, run 1 stands on its talk frame again, so the new person's footage
    // replaces the first person's under the same lower third.
    [share('inputs', 0) - 1e-6, OUTRO_LANDED],
    [share('inputs', 0), STILL_TIME],
  ],
  2: [
    [share('inputs', SWAP), CLIP_ALONE],
    [share('inputs', 0.6), STILL_TIME],
  ],
};

/**
 * Where a render's clock stands at a progress, for the scroll's scrub. Run 1 plays its intro card in, crosses into
 * the clip, holds the clip alone, lands its lower third at the start of the name beat, rests on the talk frame
 * through the bars, the logo and the music, then plays the outro card in. Run 2 holds the clip alone, then lands its
 * bar over the first half of new inputs. Linear between the points, never backwards within a beat; run 1 cuts back
 * to its talk frame as the swap begins.
 */
export const runTime = (run: 1 | 2, progress: number): number => {
  const keys = KEYS[run];
  const p = clamp01(Number.isNaN(progress) ? 0 : progress);
  const after = keys.findIndex(([at]) => at > p);
  const first = keys[0] ?? [0, 0];

  if (after === 0) return first[1];

  if (after === -1) return keys.at(-1)?.[1] ?? first[1];

  const [fromAt, fromTime] = keys[after - 1] ?? first;
  const [toAt, toTime] = keys[after] ?? first;

  return mix(fromTime, toTime, (p - fromAt) / (toAt - fromAt));
};

/** The stage timeline's segments: twelve beats, six chapters, so every notch is a 44 px target on a phone. */
export type ChapterId = 'intro' | 'clip' | 'lowerThird' | 'finish' | 'outro' | 'runs';

const CHAPTER_BEATS: readonly (readonly [ChapterId, readonly Beat[]])[] = [
  ['intro', ['intro', 'transition']],
  ['clip', ['clip']],
  ['lowerThird', ['name', 'role', 'accent']],
  ['finish', ['logo', 'music']],
  ['outro', ['outro']],
  ['runs', ['inputs', 'change', 'again']],
];

export const CHAPTERS: readonly { id: ChapterId; first: Beat; at: number }[] = CHAPTER_BEATS.map(([id, beats]) => {
  const first = beats[0] ?? 'intro';

  return { id, first, at: STARTS[first] };
});

export const chapterOf = (beat: Beat): ChapterId =>
  CHAPTER_BEATS.find(([, beats]) => beats.includes(beat))?.[0] ?? 'intro';

/** Where the page scrolls so a beat sits at its midpoint, for a track at `top` in the document. */
export const beatScrollTop = (
  beat: Beat,
  track: { top: number; height: number },
  viewport: number,
  stickyTop: number
): number => track.top - stickyTop + (track.height - (viewport - stickyTop)) * beatMid(beat);
