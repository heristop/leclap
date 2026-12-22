// The highlight and spotlight styles of a walkthrough focus, drawn on the composed section frame. Both lower the
// same timeline on the shared motion vocabulary (core/motion/focus-easing.ts): the mark settles onto its region
// from slightly larger as it fades in with the step's caption, glides from one region to the next, and releases
// (shorter, front-loaded, opening slightly) around a step that names no region and before the section ends, so it
// never cuts with the clip. Stepped drawbox samples over each transition, one enable window per held region. The
// highlight is a ring of four strokes with softened corners, the spotlight veils around a hole whose edge is
// feathered by two lighter bands (in steps of equal contrast). While a mark moves or ramps only the cheap shape is
// sampled (the four strokes, the four veils); the corners and the feather bands are drawn over held spans, coming
// in over their first two frames and then one constant box each, so the filter count stays bounded however long
// the ramp (tests/layout-walkthrough-mark-budget.test.ts). drawbox only: an on-device filter.

import type { Filter } from '@/core/types';
import { WALKTHROUGH_FOCUS_RAMP, type WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import { DEFAULT_FOCUS_THICKNESS } from '../../schemas/focus-looks';
import { mapSourceRect, type Rect } from '../../core/layout/comparison-geometry';
import type { WalkthroughPlace } from '../../core/layout/walkthrough-geometry';
import { walkthroughFocusTransitions, type FocusTransition } from '../../core/layout/walkthrough-timeline';
import { fmt } from '../../core/motion/hermite';
import { FOCUS_ENTRY, focusExit, FOCUS_EXIT_SHARE, FOCUS_MOVE, FOCUS_SETTLE } from '../../core/motion/focus-easing';
import { BRAND, boxes, mergeRuns, sampleSteps, windowExpr, withAlpha } from './graphics-spec';
import type { LayoutEnv } from './layout-env';
import { veils } from './layout-comparison-focus';

const DIM = 0.5;
const DIM_COLOR = '#000000';
/** The width of each feather band around the spotlight hole, in frame pixels. */
const FEATHER = 4;
/** The highlight's corner squares, relative to its strokes: the ring reads rounded rather than square. */
const CORNER = 0.45;
export const UNAVAILABLE = '[walkthrough_focus_unavailable]';
const EPSILON = 1e-9;

export interface GlideSample {
  from: number;
  to: number;
  /** In capture pixels. */
  rect: Rect;
  /** Relative to the peak, in [0, 1]. */
  alpha: number;
}

function lerp(u: number, v: number, p: number): number {
  return u + (v - u) * p;
}

function lerpRect(a: Rect, b: Rect, p: number): Rect {
  return { x: lerp(a.x, b.x, p), y: lerp(a.y, b.y, p), w: lerp(a.w, b.w, p), h: lerp(a.h, b.h, p) };
}

/** `rect` grown by `by` on every side, on the same centre. */
function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by };
}

/** `rect` grown by `share` of its smaller side: how a mark sits while it settles or releases. */
function loosened(rect: Rect, share: number): Rect {
  return share === 0 ? rect : grow(rect, share * Math.min(rect.w, rect.h));
}

/**
 * A mark releasing its region from `at` over `span`: it opens and fades from the first frame, so the relief
 * lands on the frame the caption changes. The last sample would be fully faded, so it is not drawn.
 */
export function releaseSamples(rect: Rect, at: number, span: number, fps: number): GlideSample[] {
  const steps = sampleSteps(at, span, fps);

  return steps.flatMap(({ from, to, p }) => {
    const q = focusExit(p);

    return q >= 1 ? [] : [{ from, to, rect: loosened(rect, (FOCUS_SETTLE / 2) * q), alpha: 1 - q }];
  });
}

/**
 * The drawbox samples of one transition: a glide between two regions is sampled at the middle of each window over
 * `ramp`, so no sample repeats either end; an entry settles over `ramp` and ends on the peak; a release takes a
 * shorter span and starts on the peak.
 */
export function glideSamples(transition: FocusTransition, ramp: number, fps: number): GlideSample[] {
  const { at, until, from, to } = transition;
  const span = Math.min(ramp, until - at);

  if (span <= 0 || (!from && !to)) return [];

  if (!to) return releaseSamples(from as Rect, at, Math.min(ramp * FOCUS_EXIT_SHARE, until - at), fps);

  const steps = sampleSteps(at, span, fps);
  const frames = steps.length;

  return steps.map(({ from: start, to: end, p }) => {
    if (from) return { from: start, to: end, rect: lerpRect(from, to, FOCUS_MOVE(p - 0.5 / frames)), alpha: 1 };

    const eased = FOCUS_ENTRY(p);

    return { from: start, to: end, rect: loosened(to, FOCUS_SETTLE * (1 - eased)), alpha: eased };
  });
}

/** The ring around `rect`: four strokes `t` thick, and the four corner squares at a lower alpha. */
function ring(rect: Rect, t: number): { strokes: Rect[]; corners: Rect[] } {
  const { x, y, w, h } = rect;
  const [right, bottom] = [x + w - t, y + h - t];

  return {
    strokes: [
      { x: x + t, y, w: w - 2 * t, h: t },
      { x: x + t, y: bottom, w: w - 2 * t, h: t },
      { x, y: y + t, w: t, h: h - 2 * t },
      { x: right, y: y + t, w: t, h: h - 2 * t },
    ],
    corners: [
      { x, y, w: t, h: t },
      { x: right, y, w: t, h: t },
      { x, y: bottom, w: t, h: t },
      { x: right, y: bottom, w: t, h: t },
    ],
  };
}

/**
 * `rect` clipped to `bounds`. When they do not meet it is empty, on the edge of `bounds` nearest to it, so the
 * veils around it still stop at the pane (a declared size can map a region past the capture).
 */
function clip(rect: Rect, bounds: Rect): Rect {
  const [right, bottom] = [bounds.x + bounds.w, bounds.y + bounds.h];
  const x = Math.min(Math.max(rect.x, bounds.x), right);
  const y = Math.min(Math.max(rect.y, bounds.y), bottom);

  return {
    x,
    y,
    w: Math.max(0, Math.min(rect.x + rect.w, right) - x),
    h: Math.max(0, Math.min(rect.y + rect.h, bottom) - y),
  };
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

/** How a style draws its mark, every rect in frame pixels and every alpha relative to the peak. */
interface Draw {
  /** The cheap shape of a mark that moves or ramps: the strokes, or the veils alone. */
  moving: (rect: Rect, alpha: number, enable: string) => Filter[];
  /** A held mark at full strength, less its detail: the same strokes, or the full dim past the feather. */
  base: (rect: Rect, enable: string) => Filter[];
  /** The held mark's detail (the corners, or the feather bands) at `share` of its strength; at 0 it looks moving. */
  detail: (rect: Rect, share: number, enable: string) => Filter[];
}

/** The samples a held mark's detail takes to come in, before it holds as one box. */
const DETAIL_FRAMES = 2;
/** The most samples a second a mark takes: each one is a set of drawbox filters in the graph. */
const MARK_RATE = 30;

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
  // Samples a second: the frame rate, at most MARK_RATE, so a 60 fps render steps its marks every other frame and
  // costs what a 30 fps one does.
  const rate = Math.min(env.fps, MARK_RATE);

  function mapped(rect: Rect): Rect {
    return mapSourceRect(rect, fit, place.rect);
  }

  // The rect the mark last reached: a step skipped for lasting no time never draws, so the next step starts from
  // what is on screen, not from the skipped step's rect (as the zoom camera does).
  let shown: Rect | null = null;

  return walkthroughFocusTransitions(layout, env.duration).flatMap((raw) => {
    // A step past the section's end never runs: the previous mark holds and releases inside the section.
    const step = { ...raw, until: Math.min(raw.until, env.duration) };

    if (Math.min(ramp, step.until - step.at) <= 0) return [];

    const transition = { ...step, from: shown };
    const entry = entryRamp(transition);

    shown = step.to;

    // A sample is cut at the next step's start: a ramp that is not a whole number of samples would otherwise
    // overrun it, and both marks would draw on that frame.
    const sampled = glideSamples(transition, entry, rate).map((sample) => ({
      ...sample,
      to: Math.min(sample.to, transition.until),
    }));
    const samples = sampled
      .map((sample) => ({ ...sample, to: Math.min(sample.to, env.duration), rect: mapped(sample.rect) }))
      .filter((sample) => sample.from < sample.to);
    const runs = mergeRuns(samples, (s) => `${s.rect.x},${s.rect.y},${s.rect.w},${s.rect.h}@${fmt(s.alpha)}`);
    const moving = runs.flatMap((run) => draw.moving(run.rect, run.alpha, windowExpr(run.from, run.to)));
    // Where the last sample ends, on whole samples: the held mark (or its release) starts there, never on a frame
    // the transition still draws.
    const settled = sampled.at(-1)?.to ?? transition.at;

    if (!transition.to || transition.until <= settled + EPSILON) return moving;

    return [...moving, ...held(transition.to, settled, transition.until)];
  });

  // The last mark arrives over a shorter ramp when its own would leave too little of the clip to release in: the
  // release keeps at least half its span, or, short of room for both, the share its span has of both.
  function entryRamp(transition: FocusTransition): number {
    const room = transition.until - transition.at;
    const exit = ramp * FOCUS_EXIT_SHARE;

    if (!transition.to || transition.until < env.duration) return ramp;

    const least = Math.min(exit / 2, (room * exit) / (ramp + exit));
    const shortened = room - least;

    // On whole samples, so the entry's samples end where it says and the release keeps its room.
    return shortened >= ramp ? ramp : Math.max(1, Math.floor(shortened * rate + EPSILON)) / rate;
  }

  // Half-open, as the samples are: the held mark is gone on the frame the next transition starts. The last one
  // releases before the section ends rather than cutting with it.
  function held(rect: Rect, from: number, until: number): Filter[] {
    const release = until >= env.duration ? Math.min(ramp * FOCUS_EXIT_SHARE, until - from) : 0;
    const hold = until - release;
    const steady = hold > from ? still(mapped(rect), from, hold) : [];
    const samples = release > 0 ? releaseSamples(rect, hold, release, rate) : [];
    const inside = samples.map((s) => ({ ...s, to: Math.min(s.to, env.duration) })).filter((s) => s.from < s.to);

    return [...steady, ...inside.flatMap((s) => draw.moving(mapped(s.rect), s.alpha, windowExpr(s.from, s.to)))];
  }

  // A held mark: its base in one box over the hold, its detail coming in over the first frames, so nothing pops
  // as the mark settles.
  function still(rect: Rect, from: number, until: number): Filter[] {
    const frames = Array.from({ length: DETAIL_FRAMES }, (_, f) => ({
      start: from + f / rate,
      end: Math.min(until, from + (f + 1) / rate),
      share: (f + 1) / (DETAIL_FRAMES + 1),
    })).filter((frame) => frame.start < frame.end);
    const settled = Math.min(until, from + DETAIL_FRAMES / rate);
    const ramping = frames.flatMap((frame) => draw.detail(rect, frame.share, windowExpr(frame.start, frame.end)));
    const full = settled < until ? draw.detail(rect, 1, windowExpr(settled, until)) : [];

    return [...draw.base(rect, windowExpr(from, until)), ...ramping, ...full];
  }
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
    const thickness = Math.round(focus.thickness ?? DEFAULT_FOCUS_THICKNESS);

    // A region too small for its ring is one filled box, so it never disappears.
    function tiny(rect: Rect): boolean {
      return rect.w <= 2 * thickness || rect.h <= 2 * thickness;
    }

    function shape(rect: Rect, alpha: number, enable: string): Filter[] {
      if (tiny(rect)) return boxes([rect], withAlpha(color, alpha), enable);

      return boxes(ring(rect, thickness).strokes, withAlpha(color, alpha), enable);
    }

    return {
      moving: shape,
      base: (rect, enable) => shape(rect, 1, enable),
      detail: (rect, share, enable) =>
        tiny(rect) ? [] : boxes(ring(rect, thickness).corners, withAlpha(color, CORNER * share), enable),
    };
  });
}

/**
 * The alpha of a feather level `share` of the way from the hole (0) to the full dim (1). The eye reads a step of
 * the veil by the ratio of the light on either side, so the levels let through a geometric run of it (equal
 * ratios), not an even one, whose last step, onto the full dim, would read harshest.
 */
function featherAlpha(dim: number, share: number): number {
  return 1 - (1 - dim) ** share;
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

    // The full dim stops two bands from the hole; the bands feather the edge.
    function bands(hole: Rect): { inner: Rect; outer: Rect } {
      return { inner: clip(grow(hole, FEATHER), place.rect), outer: clip(grow(hole, 2 * FEATHER), place.rect) };
    }

    function tone(alpha: number): string {
      return withAlpha(color, alpha);
    }

    return {
      // Moving, the veils alone stop halfway through the feather.
      moving: (hole, alpha, enable) => boxes(veils(place.rect, bands(hole).inner), tone(dim * alpha), enable),
      base: (hole, enable) => boxes(veils(place.rect, bands(hole).outer), tone(dim), enable),
      // From the moving look (the outer band at the full dim, nothing by the hole) to the feather.
      detail: (hole, share, enable) => {
        const { inner, outer } = bands(hole);
        const far = dim + (featherAlpha(dim, 2 / 3) - dim) * share;

        return [
          ...boxes(veils(outer, inner), tone(far), enable),
          ...boxes(veils(inner, clip(hole, place.rect)), tone(featherAlpha(dim, 1 / 3) * share), enable),
        ];
      },
    };
  });
}
