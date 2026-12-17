import type { Rect } from './comparison-geometry';
import type { FocusTransition } from './walkthrough-timeline';
import { fmt } from '../motion/hermite';
import { FOCUS_ARRIVE_DELAY, FOCUS_ENTRY, FOCUS_GLIDE, FOCUS_LOOK_EXIT_SHARE } from '../motion/focus-easing';

// The timeline of a spotlight look past classic (editor/presets/layout-walkthrough-looks.ts). Pure. Each step that
// names a region either enters (the dim eases in over the ramp) or glides in from the previous region over
// FOCUS_GLIDE; a step without one, or a cut when glide is off, releases the region over FOCUS_LOOK_EXIT_SHARE of
// the ramp, and the last region releases before the section ends.

const EPSILON = 1e-9;

export interface LookStep {
  /** The region. */
  rect: Rect;
  /** Its hole comes in: the entry, or the start of the glide from the previous region. */
  start: number;
  /** The region it glides from; null when it enters. */
  from: Rect | null;
  /** Seconds of that glide (0: it enters). */
  glide: number;
  /** The region settles from here. */
  arrive: number;
  /** Its dim ramp starts here when it enters; null when it glides in. */
  entry: number | null;
  /** Its hole is gone: handed to the next region's glide, or released. */
  end: number;
  /** The next region glides away from it. */
  leave: { at: number; to: Rect; span: number } | null;
  /** Its release: the dim fades out around it. */
  exit: { at: number; span: number } | null;
}

export interface DimSample {
  from: number;
  to: number;
  /** The dim's strength, relative to the look's. */
  alpha: number;
}

export interface LookTimelineOptions {
  ramp: number;
  glide: boolean;
  duration: number;
  /** Samples a second of a ramp. */
  rate: number;
}

function entered(rect: Rect, at: number, duration: number): LookStep {
  return {
    rect,
    start: at,
    from: null,
    glide: 0,
    arrive: at + FOCUS_ARRIVE_DELAY,
    entry: at,
    end: duration,
    leave: null,
    exit: null,
  };
}

// `current` hands its hole to the region `to` gliding in at `at`.
function glided(current: LookStep, to: Rect, at: number, until: number, duration: number): LookStep {
  const span = Math.min(FOCUS_GLIDE, until - at);

  current.end = at;
  current.leave = { at, to, span };

  return { ...entered(to, at, duration), from: current.rect, glide: span, arrive: at + span, entry: null };
}

// `current` lets its region go from `at`, within the step; returns when the release is over.
function released(current: LookStep, at: number, until: number, exitSpan: number): number {
  const span = Math.min(exitSpan, until - at);

  current.exit = { at, span };
  current.end = at + span;

  return at + span;
}

// The region shown after `transition`: the next one gliding in, or entering after a release; null when none is.
function advance(
  current: LookStep | null,
  transition: FocusTransition,
  options: LookTimelineOptions & { exitSpan: number }
): LookStep | null {
  const { at, until, to } = transition;

  if (current && to && options.glide) return glided(current, to, at, until, options.duration);

  // A cut fades the region out, then the next one in.
  const free = current ? released(current, at, until, options.exitSpan) : at;

  return to && until - free > EPSILON ? entered(to, free, options.duration) : null;
}

export function lookTimeline(
  transitions: readonly FocusTransition[],
  options: LookTimelineOptions
): { steps: LookStep[]; dim: DimSample[] } {
  const { ramp, duration } = options;
  const exitSpan = ramp * FOCUS_LOOK_EXIT_SHARE;
  const steps: LookStep[] = [];
  let current: LookStep | null = null;

  for (const transition of transitions) {
    const until = Math.min(transition.until, duration);

    if (until - transition.at <= EPSILON) continue;

    current = advance(current, { ...transition, until }, { ...options, exitSpan });

    if (current && !steps.includes(current)) steps.push(current);
  }

  if (current) released(current, Math.max(current.start, duration - exitSpan), duration, exitSpan);

  return { steps, dim: dimSamples(steps, options) };
}

function entrySamples(step: LookStep, entry: number, options: LookTimelineOptions): DimSample[] {
  const span = Math.min(options.ramp, (step.exit?.at ?? step.end) - entry);

  return sampleRamp(entry, span, options.rate, FOCUS_ENTRY);
}

function sampleRamp(at: number, span: number, rate: number, alpha: (p: number) => number): DimSample[] {
  const frames = Math.max(1, Math.ceil(span * rate - EPSILON));

  return Array.from({ length: frames }, (_, f) => ({
    from: at + (f * span) / frames,
    to: at + ((f + 1) * span) / frames,
    alpha: alpha((f + 1) / frames),
  }));
}

// Consecutive samples of one strength merge into one window.
function merged(samples: readonly DimSample[]): DimSample[] {
  const runs: DimSample[] = [];

  for (const sample of samples) {
    const last = runs.at(-1);

    if (last && fmt(last.alpha) === fmt(sample.alpha) && Math.abs(last.to - sample.from) < EPSILON) {
      last.to = sample.to;
      continue;
    }

    runs.push({ ...sample });
  }

  return runs;
}

/** The dim's strength over time: eased in from each entry, full until the release, eased out over the release. */
export function dimSamples(steps: readonly LookStep[], options: LookTimelineOptions): DimSample[] {
  const samples: DimSample[] = [];
  let full = 0;

  for (const step of steps) {
    const entry = step.entry === null ? [] : entrySamples(step, step.entry, options);

    samples.push(...entry);
    full = entry.at(-1)?.to ?? full;

    if (!step.exit) continue;

    const { at, span } = step.exit;
    const release = sampleRamp(at, span, options.rate, (p) => 1 - FOCUS_ENTRY(p));

    if (full < at) samples.push({ from: full, to: at, alpha: 1 });

    samples.push(...release.filter((sample) => sample.alpha > EPSILON));
  }

  return merged(samples);
}
