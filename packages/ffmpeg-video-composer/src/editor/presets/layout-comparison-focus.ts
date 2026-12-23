// Focus zoom and spotlight of the `comparison` layout. The zoom is a `zoompan` on a supersampled pane, driven
// by the pane's own frame counter, so the hold runs first and the push reads the section clock. The spotlight
// is four `drawbox` veils around the mapped rect, drawn on the composed frame. Both keep working without
// `zoompan`: the panes stay static and the spotlight maps through an unzoomed view.
//
// Each pane may have its own rect (`rects`). A zoom may zoom the whole pane, letterbox included (`frame: pane`),
// moving its centre from the pane's to the rect's. The marks that follow the picture (a `follow` spotlight and
// the `outline`) are drawn on the pane before the zoom, for the whole hold, so they move with it.

import { reversed } from '@/core/array-compat';
import type { Filter } from '@/core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import {
  focusView,
  mapSourceRect,
  type Fit,
  type FocusView,
  type Rect,
  type Size,
} from '@/core/layout/comparison-geometry';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { fmt } from '@/core/motion/hermite';
import { boxes, windowExpr, withAlpha } from './graphics-spec';
import type { LayoutEnv } from './layout-env';

const FADE_SECONDS = 0.24;
const FADE_STEPS = 3;
export const MAX_ZOOM = 4;
export const SUPERSAMPLE = 2;
/**
 * The largest side a zoom supersamples to: the capture bound of a cursor track (layout-cursor.schemas.ts). A
 * capture wider or taller than this over SUPERSAMPLE, probed or declared, is not zoomed.
 */
export const SUPERSAMPLED_MAX_SIDE = 16_384;

/** Why a capture of `size` cannot be supersampled for a zoom; null when it can. */
export function tooLargeToZoom(size: Size): string | null {
  if (SUPERSAMPLE * Math.max(size.w, size.h) <= SUPERSAMPLED_MAX_SIDE) return null;

  return `the capture is ${size.w}x${size.h}, past the ${SUPERSAMPLED_MAX_SIDE / SUPERSAMPLE} px a side a zoom supersamples`;
}

export interface PanePlace {
  index: number;
  /** The pane on the output frame. */
  rect: Rect;
  /** The first pane: a `canvas` rect is read against it and repeated on the other pane. */
  origin: Rect;
  size: Size | null;
  fit: Fit | null;
  cover: boolean;
  /** The window of the capture a close-up shows (`panes[].crop`); `size` and `fit` are then the window's. */
  crop?: Rect;
  /** The pane's accent colour, the default colour of its outline. */
  accent?: string;
}

export interface FocusPlan {
  /** The full zoom as a view of the capture, for mapping capture rects onto the frame. */
  view: FocusView;
  /** capture: supersample, push, back to the fitted size; pane: push on the supersampled pane, at its size. */
  filters: Filter[];
  frame: 'capture' | 'pane';
}

type Tuple = readonly number[];

/** The rect of one pane: its own (`rects`) or the shared one (`rect`). */
export function paneTuple(entry: { rect?: Tuple; rects?: readonly Tuple[] }, index: number): Tuple | undefined {
  return entry.rects?.[index] ?? entry.rect;
}

export type Note = (message: string) => void;

/** The cover fit: the capture fills the pane and the overflow is cropped evenly. */
export function coverFit(size: Size, pane: Size): Fit {
  const scale = Math.max(pane.w / size.w, pane.h / size.h);
  const w = Math.round(size.w * scale);
  const h = Math.round(size.h * scale);

  return { scale, w, h, x: Math.floor((pane.w - w) / 2), y: Math.floor((pane.h - h) / 2) };
}

// A canvas rect is read against the first pane and repeated on the other; a per-pane one against its own pane.
export function sourceRect(
  tuple: Tuple | undefined,
  space: 'source' | 'canvas' | undefined,
  place: PanePlace,
  own = false
): Rect | null {
  if (!tuple) return null;

  const rect = { x: tuple[0], y: tuple[1], w: tuple[2], h: tuple[3] };

  if (space !== 'canvas') return rect;

  if (!place.fit) return null;

  const { fit } = place;
  const origin = own ? place.rect : place.origin;

  return {
    x: (rect.x - origin.x - fit.x) / fit.scale,
    y: (rect.y - origin.y - fit.y) / fit.scale,
    w: rect.w / fit.scale,
    h: rect.h / fit.scale,
  };
}

function smooth(frames: string, edge: number, ramp: number): string {
  const p = `clip((${frames}-${fmt(edge)})/${fmt(ramp)},0,1)`;

  return `${p}*${p}*(3-2*${p})`;
}

/** 0 before the push, 1 while it holds, 0 after the ramp out: smoothstep in, smoothstep out, in frames. */
function progress(layout: ComparisonLayout, fps: number): string | null {
  const zoom = comparisonTimeline(layout, fps).zoom;

  if (!zoom) return null;

  const ramp = Math.max(zoom.ramp * fps, 0.001);
  const rampIn = smooth('on', zoom.at * fps - ramp, ramp);
  const rampOut = smooth('on', zoom.until * fps, ramp);

  return `(${rampIn})*(1-(${rampOut}))`;
}

// Why the build or the capture cannot have the zoom at all: no zoompan, or a capture too large to supersample (a
// zoom of the whole pane supersamples the pane, not the capture).
function refusal(
  focus: NonNullable<ComparisonLayout['focus']>,
  place: PanePlace,
  env: Pick<LayoutEnv, 'missing'>
): string | null {
  if (env.missing?.has('zoompan')) return 'zoompan is absent from this FFmpeg build';

  if (place.size === null || focus.frame === 'pane') return null;

  return tooLargeToZoom(place.size);
}

export function focusPlan(
  layout: ComparisonLayout,
  place: PanePlace,
  env: Pick<LayoutEnv, 'fps' | 'missing'>,
  note: Note
): FocusPlan | null {
  const { focus } = layout;

  if (!focus) return null;

  const reason = refusal(focus, place, env);

  if (reason) {
    note(`[comparison_focus_unavailable] ${reason}; the panes stay unzoomed`);

    return null;
  }

  const { size, fit } = place;
  const rect = sourceRect(paneTuple(focus, place.index), focus.space, place, focus.rects !== undefined);
  const expr = progress(layout, env.fps);

  if (place.cover || !size || !fit || !rect || !expr) {
    note('[comparison_focus_unavailable] focus needs a contain fit and a known capture size; the panes stay unzoomed');

    return null;
  }

  const run = { p: `(${expr})`, fps: env.fps };

  return focus.frame === 'pane' ? paneFocus(focus, rect, place, fit, run) : captureFocus(focus, rect, size, fit, run);
}

type Focus = NonNullable<ComparisonLayout['focus']>;

// The zoom of the capture inside its fitted box: supersample, push, back to the fitted size (the caller pads).
function captureFocus(focus: Focus, rect: Rect, size: Size, fit: Fit, run: { p: string; fps: number }): FocusPlan {
  const view = focusView(rect, size, MAX_ZOOM, zoomScale(focus, rect, size, (focus.padding ?? 0) / fit.scale));
  const { p } = run;

  return {
    view,
    frame: 'capture',
    filters: [
      { type: 'scale', value: `${SUPERSAMPLE * size.w}:${SUPERSAMPLE * size.h}:flags=lanczos` },
      {
        type: 'zoompan',
        value:
          `z='1+(${fmt(view.scale)}-1)*${p}':x='${SUPERSAMPLE * view.vx}*${p}':y='${SUPERSAMPLE * view.vy}*${p}'` +
          `:d=1:s=${fit.w}x${fit.h}:fps=${run.fps}`,
      },
      { type: 'setsar', value: '1' },
    ],
  };
}

// With a padding, `scale` is the most the zoom reaches: it stops where the rect and its padding fill the area.
export function zoomScale(
  focus: { scale?: number; padding?: number },
  rect: Rect,
  area: Size,
  padding: number
): number | undefined {
  if (focus.padding === undefined) return focus.scale;

  const fitted = Math.min(area.w / (rect.w + 2 * padding), area.h / (rect.h + 2 * padding));

  return Math.max(1, Math.min(focus.scale ?? MAX_ZOOM, fitted));
}

/** A capture rect in pane px, rounded to whole pixels: each axis by the size the picture was scaled to. */
export function paneRect(rect: Rect, fit: Fit, size: Size): Rect {
  const [kx, ky] = [fit.w / size.w, fit.h / size.h];

  return {
    x: Math.round(fit.x + rect.x * kx),
    y: Math.round(fit.y + rect.y * ky),
    w: Math.round(rect.w * kx),
    h: Math.round(rect.h * ky),
  };
}

// The camera of a zoom of the whole pane, on one axis: from the pane's centre to the rect's as it zooms.
function camera(axis: 'iw' | 'ih', centre: number, p: string): string {
  return `clip(${axis}/2+(${fmt(SUPERSAMPLE * centre)}-${axis}/2)*${p}-${axis}/zoom/2,0,${axis}-${axis}/zoom)`;
}

// The zoom of the whole pane: zoompan on the supersampled pane (the caller fits and pads it), its centre moving
// from the pane's to the rect's with the zoom, clamped to the pane. Its view is restated on the capture.
function paneFocus(focus: Focus, rect: Rect, place: PanePlace, fit: Fit, run: { p: string; fps: number }): FocusPlan {
  const pane = { w: place.rect.w, h: place.rect.h };
  const target = paneRect(rect, fit, place.size as Size);
  const full = focusView(target, pane, MAX_ZOOM, zoomScale(focus, target, pane, focus.padding ?? 0));
  const s = full.scale;
  const [cx, cy] = [target.x + target.w / 2, target.y + target.h / 2];
  const left = Math.min(Math.max(cx - pane.w / (2 * s), 0), pane.w - pane.w / s);
  const top = Math.min(Math.max(cy - pane.h / (2 * s), 0), pane.h - pane.h / s);

  return {
    view: {
      scale: s,
      vx: (s * left - (s - 1) * fit.x) / (fit.scale * s),
      vy: (s * top - (s - 1) * fit.y) / (fit.scale * s),
      vw: Math.round(pane.w / s / fit.scale),
      vh: Math.round(pane.h / s / fit.scale),
    },
    frame: 'pane',
    filters: [
      {
        type: 'zoompan',
        value:
          `z='1+(${fmt(s)}-1)*${run.p}':x='${camera('iw', cx, run.p)}':y='${camera('ih', cy, run.p)}'` +
          `:d=1:s=${pane.w}x${pane.h}:fps=${run.fps}`,
      },
      { type: 'setsar', value: '1' },
    ],
  };
}

function clamp(rect: Rect, pane: Rect): Rect {
  const left = Math.max(pane.x, rect.x);
  const top = Math.max(pane.y, rect.y);
  const right = Math.min(pane.x + pane.w, rect.x + rect.w);
  const bottom = Math.min(pane.y + pane.h, rect.y + rect.h);

  return { x: left, y: top, w: Math.max(0, right - left), h: Math.max(0, bottom - top) };
}

/** The spotlight rect on the output frame, for one pane. */
function spotlightRect(layout: ComparisonLayout, place: PanePlace, view: FocusView | null): Rect | null {
  const { spotlight } = layout;
  const tuple = spotlight ? paneTuple(spotlight, place.index) : undefined;

  if (!spotlight || !tuple) return null;

  const [x, y, w, h] = tuple;

  if (spotlight.space === 'canvas') {
    const origin = spotlight.rects ? place.rect : place.origin;

    return clamp({ x: x + place.rect.x - origin.x, y: y + place.rect.y - origin.y, w, h }, place.rect);
  }

  if (!place.fit) return null;

  return mapSourceRect({ x, y, w, h }, place.fit, place.rect, view);
}

/** Four boxes covering the pane around the hole. */
export function veils(pane: Rect, hole: Rect): Rect[] {
  const bottom = hole.y + hole.h;
  const right = hole.x + hole.w;

  return [
    { x: pane.x, y: pane.y, w: pane.w, h: hole.y - pane.y },
    { x: pane.x, y: bottom, w: pane.w, h: pane.y + pane.h - bottom },
    { x: pane.x, y: hole.y, w: hole.x - pane.x, h: hole.h },
    { x: right, y: hole.y, w: pane.x + pane.w - right, h: hole.h },
  ];
}

// The hold, in section time (the overview pass plays first), or the whole focus pass without a hold.
function veilWindow(layout: ComparisonLayout, fps: number): { from: number; to: number } {
  const timeline = comparisonTimeline(layout, fps);

  if (!layout.hold) return { from: timeline.overview, to: timeline.total };

  return {
    from: timeline.overview + timeline.holdStartFrame / fps,
    to: timeline.overview + (timeline.holdStartFrame + timeline.holdFrames) / fps,
  };
}

// The veil is mapped through the full zoom, so with a zoom in effect it only shows while the zoom is full
// (progress is 1 from focus.at to focus.until); null when that never overlaps the veil window.
function zoomedWindow(
  layout: ComparisonLayout,
  fps: number,
  base: { from: number; to: number }
): { from: number; to: number } | null {
  const timeline = comparisonTimeline(layout, fps);

  if (!timeline.zoom) return base;

  const from = Math.max(base.from, timeline.overview + timeline.zoom.at);
  const to = Math.min(base.to, timeline.overview + timeline.zoom.until);

  return to > from ? { from, to } : null;
}

/** Stepped alpha windows: fade in, hold at the peak, fade out; equal levels merge into the peak window. */
function fadeSteps(from: number, to: number, peak: number): Array<{ from: number; to: number; alpha: number }> {
  const fade = Math.min(FADE_SECONDS, (to - from) / 2);
  const step = fade / FADE_STEPS;
  const ramp = Array.from({ length: FADE_STEPS - 1 }, (_, k) => k);

  return [
    ...ramp.map((k) => ({ from: from + k * step, to: from + (k + 1) * step, alpha: (peak * (k + 1)) / FADE_STEPS })),
    { from: from + (FADE_STEPS - 1) * step, to: to - (FADE_STEPS - 1) * step, alpha: peak },
    ...reversed(ramp).map((k) => ({
      from: to - (k + 1) * step,
      to: to - k * step,
      alpha: (peak * (k + 1)) / FADE_STEPS,
    })),
  ];
}

export function spotlightFilters(
  layout: ComparisonLayout,
  places: PanePlace[],
  views: Array<FocusView | null>,
  env: LayoutEnv,
  note: Note
): Filter[] {
  const { spotlight } = layout;

  // A spotlight that follows the picture is drawn on each pane (followMarks).
  if (!spotlight || spotlight.follow) return [];

  if (env.missing?.has('drawbox')) {
    note('[comparison_spotlight_unavailable] drawbox is absent from this FFmpeg build; no spotlight');

    return [];
  }

  const color = env.color(spotlight.color ?? '#000000');
  const base = veilWindow(layout, env.fps);

  return places.flatMap((place, order) => {
    const view = views[order];
    const hole = spotlightRect(layout, place, view);
    const window = view ? zoomedWindow(layout, env.fps, base) : base;

    if (!window) {
      note('[comparison_spotlight_unavailable] the focus zoom is never full while the spotlight shows; no spotlight');

      return [];
    }

    if (!hole || hole.w < 1 || hole.h < 1) {
      note('[comparison_spotlight_unavailable] the spotlight rect is outside a pane or its capture size is unknown');

      return [];
    }

    const steps = fadeSteps(window.from, window.to, spotlight.dim ?? 0.5);

    return steps.flatMap((step) =>
      boxes(veils(place.rect, hole), withAlpha(color, step.alpha), windowExpr(step.from, step.to))
    );
  });
}
