// Sub-pixel placement of the cursor. The device overlay places on whole pixels, so a slow glide would step a pixel at
// a time. The sprite is drawn at CURSOR_GRID times its size (cursor-sprite.ts `grid`, with two clear cells around
// it); each frame a crop takes a window of it shifted by whole cells (crop reads x and y per frame) and an area scale
// brings it back down, which moves the sprite by a quarter of a pixel at a time; the overlay then places that window
// on the whole pixel just right of (below) the wanted corner. Both read the same expression, so they always agree.
// crop and scale on a sprite of a few thousand pixels: the cost is the sprite's, not the picture's.
//
// Under a press the window is scaled by the press factor too: the shift is divided by it, so the hotspot stays put
// (at most two cells of the margin at the smallest press, 0.5; the factor never falls under the press scale, and the
// crop is clamped inside the margin all the same).

import type { CursorSample } from '../../core/cursor/cursor-path';
import { fmt } from '../../core/motion/hermite';
import { cursorSpriteLayout, evenSize, type CursorSpriteLayout, type CursorSpriteSpec } from './cursor-sprite';

/** Sprite cells per canvas pixel: placement to a quarter of a pixel. */
export const CURSOR_GRID = 4;
/** The largest plain sprite scale (cursor-sprite.ts MAX_SCALE): a larger cursor is drawn there and scaled up. */
const DRAWN_MAX = 8;

/** A sprite drawn on the grid, and how its crop window reads on the canvas. */
export interface GridSprite {
  /** The gridded sprite (its scale already CURSOR_GRID times the drawn one). */
  spec: CursorSpriteSpec;
  layout: CursorSpriteLayout;
  /** The crop window, in sprite px: the sprite less two cells each way. */
  win: { w: number; h: number };
  /** The window on the canvas at rest (even px). */
  rest: { w: number; h: number };
  /** The hotspot in the window at rest, canvas px, with the crop at 0. */
  hx: number;
  hy: number;
}

/** What placing a sprite reads: the window the leg crops, its size on the canvas and the hotspot in it. */
export type GridWindow = Pick<GridSprite, 'win' | 'rest' | 'hx' | 'hy'>;

function even(value: number): number {
  return Math.max(2, 2 * Math.round(value / 2));
}

/**
 * The grid sprite of `spec`, whose scale is the canvas scale wanted (it may pass the drawn cap: the sprite is drawn
 * at the cap and the window scaled up to the wanted size).
 */
export function gridSprite(spec: CursorSpriteSpec): GridSprite {
  const drawn = Math.min(DRAWN_MAX, spec.scale);
  const gridded = { ...spec, scale: Number((drawn * CURSOR_GRID).toFixed(3)), grid: CURSOR_GRID };
  const layout = cursorSpriteLayout(gridded);
  const win = { w: layout.w - 2 * CURSOR_GRID, h: layout.h - 2 * CURSOR_GRID };
  const up = spec.scale / drawn;
  const rest = { w: even((win.w * up) / CURSOR_GRID), h: even((win.h * up) / CURSOR_GRID) };

  return { spec: gridded, layout, win, rest, hx: (layout.hx * rest.w) / win.w, hy: (layout.hy * rest.h) / win.h };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * A piecewise-linear expression in `time` through the keys, less `shift`: the first value, plus each segment's change
 * as the time crosses it.
 */
export function linearExpr(keys: readonly CursorSample[], axis: 'x' | 'y', shift: number, time = 't'): string {
  let expr = fmt(round2(keys[0][axis] - shift));

  // Each step is the change between the rounded positions, not the rounded change: the steps then sum to the rounded
  // position of each key, with no drift over a long path.
  for (let i = 1; i < keys.length; i++) {
    const delta = round2(round2(keys[i][axis]) - round2(keys[i - 1][axis]));
    const span = keys[i].t - keys[i - 1].t;

    if (delta === 0 || span <= 0) continue;

    const sign = delta < 0 ? '-' : '+';
    expr += `${sign}${fmt(Math.abs(delta))}*clip((${time}-${fmt(keys[i - 1].t)})/${fmt(span)},0,1)`;
  }

  return expr;
}

/** Where the window goes and how it is cropped, per axis: the overlay's whole pixel and the crop's offset in cells. */
export interface Placement {
  x: string;
  y: string;
  cropX: string;
  cropY: string;
}

// The window's corner on the canvas, as an expression: the hotspot less its offset (scaled by the press).
function cornerExpr(keys: readonly CursorSample[], axis: 'x' | 'y', hot: number, factor: string | null, time: string) {
  if (!factor) return linearExpr(keys, axis, hot, time);

  return `${linearExpr(keys, axis, 0, time)}-${fmt(hot)}*(${factor})`;
}

// The cells the crop takes off so the sprite lands `corner` past the whole pixel the overlay picks: the overlay sits
// on floor(corner) + 1, and the window's own origin is that many cells (of `cell` canvas px each) inside the sprite,
// never past its two-cell margin.
function cropExpr(corner: string, cell: number, factor: string | null): string {
  const scale = factor ? `(${fmt(cell)}*(${factor}))` : fmt(cell);

  return `clip(round((floor(${corner})+1-(${corner}))/${scale}),0,${2 * CURSOR_GRID})`;
}

/**
 * The placement of the grid sprite with its hotspot on the keys at `time` (`t`, or a lagged time for a ghost); with
 * `factor`, the press factor expression, the window is scaled by it.
 */
export function placement(
  keys: readonly CursorSample[],
  sprite: GridWindow,
  factor: string | null,
  time = 't'
): Placement {
  const cornerX = cornerExpr(keys, 'x', sprite.hx, factor, time);
  const cornerY = cornerExpr(keys, 'y', sprite.hy, factor, time);

  return {
    x: `floor(${cornerX})+1`,
    y: `floor(${cornerY})+1`,
    cropX: cropExpr(cornerX, sprite.rest.w / sprite.win.w, factor),
    cropY: cropExpr(cornerY, sprite.rest.h / sprite.win.h, factor),
  };
}

/** The crop of the window, then the area scale back to the canvas (by the press factor too, per frame). */
export function windowFilters(sprite: GridWindow, at: Placement, factor: string | null) {
  const crop = { type: 'crop', value: `w=${sprite.win.w}:h=${sprite.win.h}:x='${at.cropX}':y='${at.cropY}'` };
  const { w, h } = sprite.rest;

  if (!factor) return [crop, { type: 'scale', value: `${w}:${h}:flags=area` }];

  return [
    crop,
    { type: 'scale', value: `w='${evenSize(w, factor)}':h='${evenSize(h, factor)}':eval=frame:flags=area` },
  ];
}
