// The cursor of a comparison pane (`panes[i].cursor`): drawn on the pane's capture right after its trim and its slow
// motion, at the section rate, before the fit, the hold, the zoom and an overview's split. The slow motion comes first
// so the capture is resampled once, after it (a capture faster than the section keeps its slow frames); the cursor is
// planned on the capture's own clock (its offset, smoothing, idle fades and presses at the capture's pace) and the plan
// put on the slowed one. Every later step treats the cursor as part of the capture: the hold freezes it (sharp:
// no motion-blur trail on the held frame), the zoom magnifies it, and in a wipe each side keeps its own, so the reveal
// shows the visible side's. The canvas is the capture itself, so the track needs no mapping, and the sprite is sized
// so that once fitted it reads at the pane size of a walkthrough's.

import type { FilterGraphChain } from '../../core/types';
import type { PressWindow } from '../../core/cursor/cursor-path';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { comparisonTimeline, comparisonWipe } from '../../core/layout/comparison-timeline';
import { fmt } from '../../core/motion/hermite';
import { checkedTrack, cursorBlocked, drawCursor } from './layout-walkthrough-cursor';
import { cursorPlan } from './layout-cursor-plan';
import { slowmoFilter } from './layout-comparison-slowmo';
import type { CursorCanvas, CursorPlan } from './layout-cursor-canvas';
import type { CursorEnv } from './layout-cursor-env';
import type { PanePlace } from './layout-comparison-focus';
import type { LayoutEnv } from './layout-env';

type Slowmo = NonNullable<ComparisonLayout['slowmo']>;

/** Which pass of the pane the cursor is drawn for. */
export interface CursorPass {
  /** The pass with the slow motion and the hold (an overview's first pass is plain). */
  motion: boolean;
  /** Tells a second drawing's labels apart ('' for the first). */
  tag?: string;
  /** Leaves the advisories to the other pass, which says the same. */
  quiet?: boolean;
  /** Where this drawing plays in the section (CursorEnv.playsAt), for the click of each press: an overview's. */
  playsAt?: CursorEnv['playsAt'];
}

/** A drawing that plays once from the start of the section, and one that plays after `first` seconds, to its hold. */
export const PLAYS_PLAIN: NonNullable<CursorEnv['playsAt']> = [{ start: 0, held: false }];
export function playsAfter(first: number): NonNullable<CursorEnv['playsAt']> {
  return [{ start: first, held: true }];
}

// The slow motion's clock (layout-comparison-slowmo.ts) at clip time `t`.
function slowedTime(t: number, slowmo: Slowmo): number {
  if (t < slowmo.at) return t;

  if (t < slowmo.at + slowmo.span) return slowmo.at + (t - slowmo.at) / slowmo.factor;

  return t + slowmo.span * (1 / slowmo.factor - 1);
}

// A piecewise-linear series on the slowed clock: a point added where the slow motion starts and where it ends (two at
// most, between two points that straddle it), so the series still bends there, then every point retimed.
function slowedSeries<T extends { t: number }>(
  series: readonly T[],
  slowmo: Slowmo,
  mix: (a: T, b: T, k: number) => Omit<T, 't'>
): T[] {
  const bounds = [slowmo.at, slowmo.at + slowmo.span];
  const cut = series.flatMap((point, i) => {
    if (i + 1 >= series.length) return [point];

    const next = series[i + 1];
    const added = bounds
      .filter((at) => point.t < at && at < next.t)
      .map((at) => ({ ...mix(point, next, (at - point.t) / (next.t - point.t)), t: at }) as T);

    return [point, ...added];
  });

  return cut.map((point) => ({ ...point, t: slowedTime(point.t, slowmo) }));
}

function lerp(a: number, b: number, k: number): number {
  return a + k * (b - a);
}

// The plan made on the capture's clock (offset applied, idle fades and presses at the capture's pace), on the slowed
// clock: the path and the visibility bend at the slow motion's ends, the presses, the rings and the skin switches
// move with it. A press's own squeeze and a ring's growth keep their length in seconds.
function slowedPlan(plan: CursorPlan, slowmo: Slowmo): CursorPlan {
  function at(t: number): number {
    return slowedTime(t, slowmo);
  }

  function press(window: PressWindow): PressWindow {
    return { ...window, down: at(window.down), up: at(window.up) };
  }

  return {
    ...plan,
    keys: slowedSeries(plan.keys, slowmo, (a, b, k) => ({ x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) })),
    visible: slowedSeries(plan.visible, slowmo, (a, b, k) => ({ v: lerp(a.v, b.v, k) })),
    presses: plan.presses.map(press),
    rings: plan.rings.map(press),
    spans: plan.spans.map((span) => ({ ...span, from: at(span.from) })),
  };
}

// In a wipe, the before pane shows until the sweep has covered it and the after pane from where it starts; the
// presses of a pane that is not on screen make no sound. Null off a wipe.
function shownDuring(layout: ComparisonLayout, index: number, fps: number): CursorEnv['shownDuring'] | null {
  const wipe = comparisonWipe(layout, fps);

  if (!wipe) return null;

  return index === 0 ? { from: 0, until: wipe.at + wipe.duration } : { from: wipe.at, until: Number.POSITIVE_INFINITY };
}

/**
 * The pane's cursor host: its clip is the comparison's window (slowed on the motion pass), its labels
 * `cmp_k<pane>[tag]_`, and on the motion pass it knows the frame a hold freezes on.
 */
function paneCursorEnv(layout: ComparisonLayout, index: number, env: LayoutEnv, pass: CursorPass): CursorEnv {
  const timeline = comparisonTimeline(layout, env.fps);
  const host: CursorEnv = {
    ...env,
    duration: pass.motion ? layout.duration + timeline.slowmoExtra : layout.duration,
    owner: `comparison pane ${index}`,
    prefix: `cmp_k${index}${pass.tag ?? ''}_`,
    ...(pass.quiet && { warn: undefined }),
    ...(pass.playsAt && { playsAt: pass.playsAt }),
  };

  const shown = shownDuring(layout, index, env.fps);
  const withShown = shown ? { ...host, shownDuring: shown } : host;

  return pass.motion && layout.hold ? { ...withShown, freezeAt: timeline.holdStartFrame / env.fps } : withShown;
}

// The pane's capture as the cursor's canvas: the capture itself, the sprite sized for the fit, and on a slowed pass
// the track retimed with the capture.
function paneCanvas(
  fit: { scale: number },
  size: CursorCanvas['size'],
  clip: { from: number; duration: number },
  slowmo?: Slowmo
): CursorCanvas {
  const [trimFrom, duration] = [clip.from, clip.duration];
  const canvas: CursorCanvas = {
    map: { x: 0, y: 0, scale: 1 },
    ratio: 1 / fit.scale,
    fitScale: fit.scale,
    size,
    trimFrom,
  };

  if (!slowmo) return canvas;

  return { ...canvas, retime: { duration, plan: (plan) => slowedPlan(plan, slowmo) } };
}

// The pane's cursor and its host when it can be drawn here; null when hidden (silently, like a walkthrough's) or
// blocked by the build or an unknown capture size (an advisory says why).
function drawable(layout: ComparisonLayout, place: PanePlace, env: LayoutEnv, pass: CursorPass) {
  const cursor = layout.panes[place.index].cursor;

  if (!cursor || cursor.visible === false) return null;

  const host = paneCursorEnv(layout, place.index, env, pass);
  const { fit, size } = place;

  if (cursorBlocked(cursor, host, fit !== null && size !== null) || fit === null || size === null) return null;

  return { cursor, host, fit, size };
}

/**
 * The chains that trim the pane's capture `label` to the comparison's window (and on the motion pass slow it), at the
 * section rate, and draw its cursor on it, and the label they end on; null when the pane has no cursor or it cannot be
 * drawn (an advisory says why, and the pane keeps its own chain).
 */
export function paneCursorLegs(
  layout: ComparisonLayout,
  place: PanePlace,
  env: LayoutEnv,
  label: string,
  pass: CursorPass
): { chains: FilterGraphChain[]; out: string } | null {
  const index = place.index;
  const ready = drawable(layout, place, env, pass);

  if (!ready) return null;

  const { cursor, host, fit, size } = ready;
  const trimFrom = layout.panes[index].trim?.from ?? 0;
  const slowed = pass.motion ? slowmoFilter(layout) : [];
  const [picture, out] = [`cmp_u${index}${pass.tag ?? ''}`, `cmp_v${index}${pass.tag ?? ''}`];
  const clip = { from: trimFrom, duration: layout.duration };
  const canvas = paneCanvas(fit, size, clip, pass.motion ? layout.slowmo : undefined);
  const drawn = drawCursor(cursor, canvas, host, picture, out);

  if (!drawn) return null;

  const head: FilterGraphChain = {
    inputs: [label],
    filters: [
      { type: 'trim', value: `start=${fmt(trimFrom)}:duration=${fmt(layout.duration)}` },
      { type: 'setpts', value: 'PTS-STARTPTS' },
      ...slowed,
      { type: 'fps', value: String(env.fps) },
    ],
    outputs: [picture],
  };

  return { chains: [head, ...drawn], out };
}

/**
 * The pointer of pane `index` as its motion pass draws it (trimmed, smoothed, pinned on each press, on the slowed clock),
 * on its capture of `size`, for a camera to follow; null when the pane has no cursor. Planned quietly: the cursor's own
 * lowering says what is wrong with it.
 */
export function panePointer(
  layout: ComparisonLayout,
  index: number,
  capture: { size: CursorCanvas['size']; fit: { scale: number } },
  env: LayoutEnv
): CursorPlan | null {
  const cursor = layout.panes[index].cursor;

  if (!cursor) return null;

  const host: CursorEnv = { ...paneCursorEnv(layout, index, env, { motion: true }), warn: undefined };
  const track = checkedTrack(cursor, host);

  if (!track) return null;

  const clip = { from: layout.panes[index].trim?.from ?? 0, duration: layout.duration };
  const canvas = paneCanvas(capture.fit, capture.size, clip, layout.slowmo);
  const clock = canvas.retime;
  const made = cursorPlan(cursor, track, canvas, clock ? { ...host, duration: clock.duration } : host);

  return made && clock ? clock.plan(made) : made;
}
