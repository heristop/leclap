// The highlight and spotlight styles of a walkthrough focus, drawn on the composed section frame. Both lower the
// same timeline: the mark eases in with the step's caption, glides along smoothstep-interpolated rects from one
// region to the next, and fades out and back in around a step that names no region (the whole capture shows then).
// Stepped drawbox samples over each transition, one enable window per held region. The highlight is a box around
// the region, the spotlight four veils around a hole on it. drawbox only: an on-device filter.

import type { Filter } from '@/core/types';
import { WALKTHROUGH_FOCUS_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { mapSourceRect, type Rect } from '../../core/layout/comparison-geometry';
import type { WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import { walkthroughFocusTransitions, type FocusTransition } from '../../core/layout/walkthrough-timeline';
import { fmt } from '../../core/motion/hermite';
import { BRAND, boxes, mergeRuns, sampleSteps, windowExpr, withAlpha } from './graphics-spec';
import type { LayoutEnv } from './layout-env';
import { veils } from './layout-comparison-focus';

const THICKNESS = 3;
const DIM = 0.5;
const DIM_COLOR = '#000000';
export const UNAVAILABLE = '[walkthrough_focus_unavailable]';

export interface GlideSample {
  from: number;
  to: number;
  /** In capture pixels. */
  rect: Rect;
  /** Relative to the peak, in [0, 1]. */
  alpha: number;
}

function smoothstep(p: number): number {
  return p * p * (3 - 2 * p);
}

function lerp(u: number, v: number, p: number): number {
  return u + (v - u) * p;
}

function lerpRect(a: Rect, b: Rect, p: number): Rect {
  return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p) };
}

/**
 * The drawbox samples of one transition, over its first `ramp` seconds: a glide between two regions is sampled at
 * the middle of each window, so no sample repeats either end; a fade in ends on the peak, a fade out starts on it.
 */
export function glideSamples(transition: FocusTransition, ramp: number, fps: number): GlideSample[] {
  const { at, until, from, to } = transition;
  const span = Math.min(ramp, until - at);

  if (span <= 0 || (!from && !to)) return [];

  const steps = sampleSteps(at, span, fps);
  const frames = steps.length;

  return steps.map(({ from: start, to: end, p }) => {
    if (from && to) return { from: start, to: end, rect: lerpRect(from, to, smoothstep(p - 0.5 / frames)), alpha: 1 };

    if (to) return { from: start, to: end, rect: to, alpha: p };

    return { from: start, to: end, rect: from as Rect, alpha: 1 - (p - 1 / frames) };
  });
}

function box(rect: Rect, color: string, thickness: string, enable: string): Filter[] {
  // drawbox treats w/h of 0 as "full size": a region mapped to nothing draws nothing.
  if (rect.w < 1 || rect.h < 1) return [];

  return [
    {
      type: 'drawbox',
      values: { x: fmt(rect.x), y: fmt(rect.y), w: fmt(rect.w), h: fmt(rect.h), color, t: thickness, enable },
    },
  ];
}

/** Why the focus cannot be drawn on this build or capture; null when it can. */
function unavailable(place: WalkthroughPlace, env: LayoutEnv): string | null {
  if (env.missing?.has('drawbox')) return 'this FFmpeg build has no drawbox';

  if (!place.fit) {
    return 'the capture size is unknown (the host cannot probe it, or its source is not a --video binding, and no size is declared)';
  }

  return null;
}

type Note = (message: string) => void;

/** One mark of the focus: `rect` in frame pixels, drawn at `alpha` (relative to the peak) while `enable` holds. */
type Draw = (rect: Rect, alpha: number, enable: string) => Filter[];

/** A style's marks for every step: the stepped samples of each transition, then the held region's mark. */
function focusMarks(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  note: Note,
  drawing: (focus: NonNullable<WalkthroughLayout['focus']>, env: LayoutEnv) => Draw
): Filter[] {
  const focus = layout.focus;

  if (!focus) return [];

  const reason = unavailable(place, env);

  if (reason) {
    note(`${UNAVAILABLE} walkthrough pane: ${reason}, so the step focus is not drawn`);

    return [];
  }

  const fit = place.fit as NonNullable<WalkthroughPlace['fit']>;
  const ramp = focus.ramp ?? WALKTHROUGH_FOCUS_RAMP;
  const draw = drawing(focus, env);

  function mapped(rect: Rect): Rect {
    return mapSourceRect(rect, fit, place.rect);
  }

  // The rect the mark last reached: a step skipped for lasting no time never draws, so the next step starts from
  // what is on screen, not from the skipped step's rect (as the zoom camera does).
  let shown: Rect | null = null;

  return walkthroughFocusTransitions(layout, env.duration).flatMap((step) => {
    if (Math.min(ramp, step.until - step.at) <= 0) return [];

    const transition = { ...step, from: shown };

    shown = step.to;

    const samples = glideSamples(transition, ramp, env.fps).map((sample) => ({ ...sample, rect: mapped(sample.rect) }));
    const runs = mergeRuns(samples, (s) => `${s.rect.x},${s.rect.y},${s.rect.w},${s.rect.h}@${fmt(s.alpha)}`);
    const moving = runs.flatMap((run) => draw(run.rect, run.alpha, windowExpr(run.from, run.to)));
    const settled = transition.at + Math.min(ramp, transition.until - transition.at);

    if (!transition.to || transition.until <= settled) return moving;

    // Half-open, as the samples are: the held mark is gone on the frame the next transition starts.
    return [...moving, ...draw(mapped(transition.to), 1, windowExpr(settled, transition.until))];
  });
}

/** The highlight boxes of every step, in frame pixels, drawn after the capture is laid on the section frame. */
export function highlightMarks(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  note: Note
): Filter[] {
  return focusMarks(layout, place, env, note, (focus, scope) => {
    const color = scope.color(focus.color ?? BRAND);
    const thickness = String(Math.round(focus.thickness ?? THICKNESS));

    return (rect, alpha, enable) => box(rect, withAlpha(color, alpha), thickness, enable);
  });
}

/** The spotlight veils of every step: the pane dimmed around the region, the hole gliding from one to the next. */
export function spotlightMarks(
  layout: WalkthroughLayout,
  place: WalkthroughPlace,
  env: LayoutEnv,
  note: Note
): Filter[] {
  return focusMarks(layout, place, env, note, (focus, scope) => {
    const color = scope.color(focus.color ?? DIM_COLOR);
    const dim = focus.dim ?? DIM;

    return (hole, alpha, enable) => boxes(veils(place.rect, hole), withAlpha(color, dim * alpha), enable);
  });
}
