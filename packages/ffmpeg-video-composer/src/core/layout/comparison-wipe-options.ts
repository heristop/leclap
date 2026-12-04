// The look of a comparison wipe (`layout.wipe`), resolved against the frame: the edge the after enters from, the
// ease of the sweep, and the divider, shadow and handle that ride the edge. Sizes are px at a 1280-wide reference
// and scale with the frame, like the comparison geometry. Pure: shared by the lowering and its tests.

import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { parseEasing } from '../motion/easing';
import type { Fit, Rect, Size } from './comparison-geometry';

export type WipeFrom = 'right' | 'left' | 'top' | 'bottom';

const REFERENCE_WIDTH = 1280;

/** The divider: white at 0.9 alpha, 2 px at 1280 wide (3 px at 1080p). */
export const WIPE_DIVIDER = { color: '#FFFFFF', alpha: 0.9, width: 2 };
/** A dark keyline `width` px wide on either side of the divider, so a light divider reads on a light capture. */
export const WIPE_KEYLINE = { color: '#000000', alpha: 0.25, width: 1 };
/** The shadow the after casts on the before: a gaussian falloff reaching `reach` px, `peak` alpha at the edge. */
export const WIPE_SHADOW = { reach: 30, peak: 0.16 };
/** The handle: a knob of `diameter` px with a soft halo of `halo` px, and chevrons `stroke` px thick. */
export const WIPE_HANDLE = { diameter: 40, halo: 6, stroke: 2.5, color: '#FFFFFF', chevrons: '#1D1D1F' };

// The curves trackExpr reads for each ease; in-out is the cubic ease the wipe has always used.
const CURVES = { 'in-out': 'ease-in-out-cubic', out: 'ease-out-cubic', linear: 'linear' } as const;
const FADE_IN_FRAMES = 3;
const FADE_OUT_FRAMES = 4;

export interface WipeLook {
  from: WipeFrom;
  /** The trackExpr curve of the edge. */
  curve: (typeof CURVES)[keyof typeof CURVES];
  /** The edge moves along x (from right or left), else along y. */
  horizontal: boolean;
  /** The after enters from the low edge (left or top): the edge moves from 0 to the pane size. */
  rising: boolean;
  divider: { color: string; width: number; keyline: number } | null;
  shadow: { reach: number; peak: number } | null;
  handle: { diameter: number; halo: number; stroke: number; color: string; chevrons: string } | null;
}

function even(n: number): number {
  return Math.max(2, 2 * Math.round(n / 2));
}

type WipeOptions = NonNullable<ComparisonLayout['wipe']>;

function dividerOf(wipe: WipeOptions, k: number): WipeLook['divider'] {
  if (wipe.divider === false) return null;

  const divider = wipe.divider ?? {};

  return {
    color: divider.color ?? WIPE_DIVIDER.color,
    width: Math.max(1, Math.round((divider.width ?? WIPE_DIVIDER.width) * k)),
    keyline: Math.max(1, Math.round(WIPE_KEYLINE.width * k)),
  };
}

function handleOf(wipe: WipeOptions, k: number, divider: WipeLook['divider']): WipeLook['handle'] {
  if (wipe.handle !== true) return null;

  return {
    diameter: even(WIPE_HANDLE.diameter * k),
    halo: even(WIPE_HANDLE.halo * k),
    stroke: Number((WIPE_HANDLE.stroke * k).toFixed(2)),
    color: divider?.color ?? WIPE_HANDLE.color,
    chevrons: WIPE_HANDLE.chevrons,
  };
}

/** The resolved wipe look on a frame. */
export function wipeLook(layout: Pick<ComparisonLayout, 'wipe'>, frame: Size): WipeLook {
  const wipe = layout.wipe ?? {};
  const k = Math.max(frame.w, frame.h) / REFERENCE_WIDTH;
  const from = wipe.from ?? 'right';
  const divider = dividerOf(wipe, k);

  return {
    from,
    curve: CURVES[wipe.ease ?? 'in-out'],
    horizontal: from === 'right' || from === 'left',
    rising: from === 'left' || from === 'top',
    divider,
    shadow: wipe.shadow === false ? null : { reach: even(WIPE_SHADOW.reach * k), peak: WIPE_SHADOW.peak },
    handle: handleOf(wipe, k, divider),
  };
}

function round(value: number): number {
  return Number(value.toFixed(6));
}

/**
 * Seconds the divider, shadow and handle take to fade in (from the sweep start) and out (to its end): 3 and 4
 * frames, or the same 3:4 share of a sweep shorter than 7 frames.
 */
export function wipeFades(sweep: { duration: number }, fps: number): { in: number; out: number } {
  const share = Math.min(1, (sweep.duration * fps) / (FADE_IN_FRAMES + FADE_OUT_FRAMES));

  return { in: round((FADE_IN_FRAMES / fps) * share), out: round((FADE_OUT_FRAMES / fps) * share) };
}

/**
 * Where the wipe runs inside its pane: the capture's fitted area rounded out to even pixels, so the sweep, the
 * divider and the handle never cross the letterbox. The whole pane when the fit is unknown, or `whole` (a cover, or
 * a zoom that moves the letterbox with the capture).
 */
export function wipeBox(pane: Size, fit: Fit | null, whole: boolean): Rect {
  if (!fit || whole) return { x: 0, y: 0, w: pane.w, h: pane.h };

  const x = 2 * Math.floor(fit.x / 2);
  const y = 2 * Math.floor(fit.y / 2);
  const right = Math.min(pane.w, 2 * Math.ceil((fit.x + fit.w) / 2));
  const bottom = Math.min(pane.h, 2 * Math.ceil((fit.y + fit.h) / 2));

  return { x, y, w: right - x, h: bottom - y };
}

// The share of the sweep's time at which the eased progress reaches `share` of the travel (the curve rises).
function timeAt(curve: WipeLook['curve'], share: number): number {
  const fn = parseEasing(curve).fn;
  let [low, high] = [0, 1];

  for (let step = 0; step < 40; step += 1) {
    const mid = (low + high) / 2;

    if (fn(mid) < share) low = mid;

    if (fn(mid) >= share) high = mid;
  }

  return high;
}

/**
 * The part of the sweep the knob shows in: from when the edge is `half` px (the knob's half size) clear of where it
 * starts to when it is `half` px short of where it ends, so the knob fades in and out on the line, never against
 * the pane's end. The whole sweep when that leaves nothing.
 */
export function knobSweep(
  sweep: { at: number; duration: number },
  curve: WipeLook['curve'],
  span: number,
  half: number
): { at: number; duration: number } {
  const share = Math.min(0.5, (half + 2) / span);
  const [from, to] = [timeAt(curve, share), timeAt(curve, 1 - share)];

  if (to <= from) return sweep;

  return { at: round(sweep.at + from * sweep.duration), duration: round((to - from) * sweep.duration) };
}
