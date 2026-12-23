// Silence trimming for recorded clips: turn `silencedetect` spans into the source windows to KEEP. Pure
// and deterministic (millisecond-rounded), so the same analysis always lowers to the same trim/concat
// graph. The explicit `options.keep` form skips the analysis and goes through the same normalisation.

import type { KeepRange, TrimSilence } from '../types';
import type { TranscribeModelName } from '../../schemas/transcribe.schemas';

export interface SilenceSpan {
  start: number;
  /** null when the silence runs to the end of the file (silencedetect printed no silence_end). */
  end: number | null;
}

/** The spoken-hesitation cut a take asks for (`trimSilence.fillers`), defaults applied. */
export interface FillerParams {
  language: string | undefined;
  model: TranscribeModelName;
  /** Extra entries (discourse markers) treated as hesitations. */
  words: string[];
  /** Seconds kept between a cut and the neighbouring words. */
  margin: number;
}

/** What the transcript analysis of a take hands the keep computation: windows to cut, words to protect. */
export interface FillerCuts {
  /** Source windows to cut, ascending. */
  cuts: KeepRange[];
  /** The same cuts grown over the shorter pause next to each, for a take that keeps its pauses (filler-pauses.ts). */
  closed?: KeepRange[];
  /** Spans of the real words: a kept piece over one is never dropped for being short. */
  protect: KeepRange[];
  /** Where the transcript has real words: never part of a silence cut, however quiet. */
  speech?: KeepRange[];
}

/** `small` hears more hesitations than the captions' `base`, and invents fewer. */
export const FILLER_DEFAULTS = { margin: 0.03, model: 'small' } as const;
/** Seconds the audio fades out and in around each join of a take cut for hesitations. */
export const FILLER_JOIN_FADE = 0.01;

export interface TrimSilenceParams {
  edges: boolean;
  gaps: boolean;
  /** Shortest pause (seconds) that counts as silence; shorter speech gaps are never cut. */
  minSilence: number;
  /** Seconds of each silence kept next to the speech it borders. */
  margin: number;
  /** Silence threshold in dBFS. */
  threshold: number;
  /** Crossfade the audio at every join, whatever was cut there. */
  crossfade: boolean;
  /** Blend the picture over the joins that would jump. */
  dissolve: boolean;
  /** Cut the spoken hesitations too; null (the default, and always for `true`) cuts none. */
  fillers: FillerParams | null;
}

export const TRIM_SILENCE_DEFAULTS = { minSilence: 0.6, margin: 0.15, threshold: -35 } as const;
/** A kept piece shorter than this (a click, a breath between two cuts) is dropped. */
export const MIN_KEEP_SECONDS = 0.2;
// A silence starting/ending this close to the clip bounds is a leading/trailing edge, not a gap.
const EDGE_EPSILON = 0.05;

function fillerParams(option: TrimSilence['fillers']): FillerParams | null {
  if (!option) return null;

  return {
    language: option.language,
    model: option.model ?? FILLER_DEFAULTS.model,
    words: option.words ?? [],
    margin: option.margin ?? FILLER_DEFAULTS.margin,
  };
}

// How the kept pieces are joined.
function joinParams({ crossfade = false, dissolve = false }: TrimSilence): { crossfade: boolean; dissolve: boolean } {
  return { crossfade, dissolve };
}

export function resolveTrimSilence(input: true | TrimSilence): TrimSilenceParams {
  const option = input === true ? { gaps: {} } : input;

  return {
    edges: option.edges ?? true,
    gaps: option.gaps !== undefined,
    minSilence: option.gaps?.minSilence ?? TRIM_SILENCE_DEFAULTS.minSilence,
    margin: option.gaps?.margin ?? TRIM_SILENCE_DEFAULTS.margin,
    threshold: option.gaps?.threshold ?? TRIM_SILENCE_DEFAULTS.threshold,
    ...joinParams(option),
    fillers: fillerParams(option.fillers),
  };
}

/** The `silencedetect` filter for these parameters (the analysis runs it once per clip). */
export function silencedetectFilter(params: Pick<TrimSilenceParams, 'threshold' | 'minSilence'>): string {
  return `silencedetect=noise=${params.threshold}dB:d=${params.minSilence}`;
}

/** Reads `silence_start: x` / `silence_end: y` pairs from silencedetect's stderr log. */
export function parseSilencedetect(log: string): SilenceSpan[] {
  const spans: SilenceSpan[] = [];

  for (const match of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    const at = Number(match[2]);
    const open = spans.at(-1);

    if (match[1] === 'start') spans.push({ start: Math.max(0, at), end: null });

    if (match[1] === 'end' && open?.end === null) open.end = at;
  }

  return spans;
}

function round(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

// The part of one silence to cut: everything for a leading/trailing edge except the margin next to the
// speech, the inside of a pause minus a margin on both sides. null when nothing is cut.
function cutOf(span: SilenceSpan, duration: number, params: TrimSilenceParams): KeepRange | null {
  const start = Math.min(Math.max(span.start, 0), duration);
  const end = Math.min(span.end ?? duration, duration);
  const leading = start <= EDGE_EPSILON;
  const trailing = end >= duration - EDGE_EPSILON;
  const enabled = leading || trailing ? params.edges : params.gaps;

  if (!enabled || end - start < params.minSilence - 1e-6) return null;

  const from = leading ? 0 : start + params.margin;
  const to = trailing ? duration : end - params.margin;

  return to - from > 0 ? [from, to] : null;
}

// A hesitation cut next to a silence the analysis found is one cut with it (the pause the "euh" sat in).
const TOUCH_SECONDS = 0.1;

/** The parts of the clip's silences that `params` cuts, ascending. */
export function silenceCuts(spans: readonly SilenceSpan[], duration: number, params: TrimSilenceParams): KeepRange[] {
  return [...spans]
    .sort((a, b) => a.start - b.start)
    .map((span) => cutOf(span, duration, params))
    .filter((cut): cut is KeepRange => cut !== null);
}

/** The hesitation cuts of a take: as heard, or with the pauses around them closed when its pauses stay. */
export function hesitationCuts(
  { cuts, closed }: Pick<FillerCuts, 'cuts' | 'closed'>,
  { gaps }: Pick<TrimSilenceParams, 'gaps'>
): KeepRange[] {
  return gaps ? cuts : (closed ?? cuts);
}

// The windows of the hesitation cuts; with gaps on, each one grows over the silence cut touching it, so the
// pause around a removed "euh" goes with it instead of leaving two short pauses that never qualified. It never
// grows over a real word that sits between the two.
function fillerWindows(
  { cuts, closed, protect }: FillerCuts,
  silences: readonly KeepRange[],
  params: TrimSilenceParams
): KeepRange[] {
  if (!params.gaps) return hesitationCuts({ cuts, closed }, params).map(([from, to]): KeepRange => [from, to]);

  function touching(left: number, right: number): boolean {
    return (
      Math.abs(right - left) <= TOUCH_SECONDS + params.margin &&
      !protect.some(([start, end]) => end > left && start < right)
    );
  }

  return cuts.map(([from, to]): KeepRange => {
    const before = silences.find(([, end]) => touching(end, from));
    const after = silences.find(([start]) => touching(to, start));

    return [Math.min(from, before?.[0] ?? from), Math.max(to, after?.[1] ?? to)];
  });
}

// Each hesitation cut grows by half a join crossfade per side. The audio legs read that half back across the
// join, so the crossfade covers exactly the signal around the pinned bounds and none of the hesitation itself.
function widened(cuts: KeepRange[], duration: number): KeepRange[] {
  const half = FILLER_JOIN_FADE / 2;

  return cuts.map(([from, to]): KeepRange => [Math.max(0, from - half), Math.min(duration, to + half)]);
}

/** Complement of the cut windows inside [0, duration], walked with a monotone cursor. */
function complement(cuts: KeepRange[], duration: number): KeepRange[] {
  const keep: KeepRange[] = [];
  let cursor = 0;

  for (const [from, to] of cuts) {
    if (from > cursor) keep.push([cursor, from]);

    cursor = Math.max(cursor, to);
  }

  if (cursor < duration) keep.push([cursor, duration]);

  return keep;
}

/**
 * The windows of a `duration`-second clip to keep, given its silences and, with `trimSilence.fillers`, the
 * hesitation cuts. Pieces shorter than MIN_KEEP_SECONDS are dropped unless they hold a protected word; a
 * clip that would lose everything (all silence) is kept whole.
 */
export function computeKeepRanges(
  spans: SilenceSpan[],
  duration: number,
  params: TrimSilenceParams,
  fillers?: FillerCuts
): KeepRange[] {
  const silences = silenceCuts(spans, duration, params);
  const found = fillers ?? { cuts: [], protect: [] };
  const cuts = [...silences, ...widened(fillerWindows(found, silences, params), duration)].sort((a, b) => a[0] - b[0]);
  const { protect } = found;
  const keep = complement(cuts, duration)
    .map(([from, to]): KeepRange => [round(from), round(to)])
    .filter(([from, to]) => to - from >= MIN_KEEP_SECONDS || protect.some(([start, end]) => end > from && start < to));

  return keep.length > 0 ? keep : [[0, round(duration)]];
}

/**
 * Normalises explicit keep ranges against the source length when it is known: each window clipped to
 * the clip, empty windows dropped. Validation already guarantees ascending, non-overlapping windows.
 */
export function clipKeepRanges(ranges: readonly KeepRange[], sourceDuration: number | null): KeepRange[] {
  const limit = sourceDuration ?? Number.POSITIVE_INFINITY;

  return ranges
    .map(([from, to]): KeepRange => [round(Math.max(0, from)), round(Math.min(to, limit))])
    .filter(([from, to]) => to > from);
}

export function keptDuration(ranges: readonly KeepRange[]): number {
  return round(ranges.reduce((sum, [from, to]) => sum + (to - from), 0));
}
