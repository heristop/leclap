// The pieces a spotlight look past classic is drawn with (layout-walkthrough-looks.ts): the backdrop's lutyuv, the
// grey `mask:` sprites of a hole, a settled region, a ring and a shadow, and the FFmpeg expressions of a region's
// track along its glides and of its settle. Pure.

import type { Filter } from '@/core/types';
import type { Rect } from '@/core/layout/comparison-geometry';
import type { LookStep } from '@/core/layout/walkthrough-look-timeline';
import { easedProgressExpr, fmt } from '@/core/motion/hermite';
import type { CurveFn } from '@/core/motion/curves';
import {
  FOCUS_ENTRY,
  FOCUS_MOVE,
  FOCUS_SETTLE_GAIN,
  FOCUS_SETTLE_SPAN,
  FOCUS_UNSETTLE,
  settleBounce,
} from '@/core/motion/focus-easing';
import type { ResolvedFocusLook } from '../../schemas/focus-looks';
import { maskUrl } from './mask-raster';
import { maskShapeCommands } from './mask-shape';
import type { PathCommand } from './path-geometry';
import { encodeCommands } from './path-svg';

type Rgb = [number, number, number];

/** The lift rises over this share more than the ramp. */
export const LIFT_RAMP_SHARE = 1.2;

/** The dim colour in limited-range BT.709 YUV, the pane's own. */
function yuvOf([r, g, b]: Rgb): Rgb {
  const y = 16 + (219 * (0.2126 * r + 0.7152 * g + 0.0722 * b)) / 255;
  const u = 128 + (224 * (-0.1146 * r - 0.3854 * g + 0.5 * b)) / 255;
  const v = 128 + (224 * (0.5 * r - 0.4542 * g - 0.0458 * b)) / 255;

  return [y, u, v];
}

function rgbOf(color: string): Rgb | null {
  const hex = /^#([0-9a-f]{6})$/i.exec(color)?.[1];

  return hex ? ([0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb) : null;
}

const NAMED = new Map<string, Rgb>([
  ['black', [0, 0, 0]],
  ['white', [255, 255, 255]],
]);

/** A colour token as the filters write it ("#rrggbb", "0xrrggbb", black, white); black when it is none of them. */
export function rgbOfToken(token: string): Rgb {
  return rgbOf(token.replace(/^0x/i, '#')) ?? NAMED.get(token.toLowerCase()) ?? [0, 0, 0];
}

/**
 * The backdrop at `strength` (0 to 1) of the look: the pane moved toward the dim colour by `dim` and its chroma
 * drained by `desaturate`, then mixed with the untouched pane by the strength, as one lutyuv.
 */
export function backdropLut(look: { dim: number; desaturate: number; color: Rgb }, strength: number): string {
  const [yc, uc, vc] = yuvOf(look.color);
  const dim = look.dim * strength;
  const chroma = 1 - strength + strength * (1 - look.desaturate) * (1 - look.dim);

  function plane(name: string, centre: number): string {
    return `${name}=${fmt(128 + (centre - 128) * dim)}+(val-128)*${fmt(chroma)}`;
  }

  return [`y=val*${fmt(1 - dim)}+${fmt(yc * dim)}`, plane('u', uc), plane('v', vc)].join(':');
}

/** An enable expression true over each window. */
export function windowsExpr(windows: ReadonlyArray<{ from: number; to: number }>): string {
  return `'${windows.map(({ from, to }) => `gte(t,${fmt(from)})*lt(t,${fmt(to)})`).join('+')}'`;
}

/** A sprite merged with a held (endless) mask runs on after its colour plate ends: cut it there. */
export function until(end: number): Filter {
  return { type: 'trim', value: `end=${fmt(end)}` };
}

function even(value: number): number {
  return 2 * Math.floor(value / 2);
}

export function grow(rect: Rect, by: number): Rect {
  return { x: rect.x - by, y: rect.y - by, w: rect.w + 2 * by, h: rect.h + 2 * by };
}

/** `rect` inside a `w`×`h` pane, on even pixels: a crop of a 4:2:0 picture snaps to them. */
export function clip(rect: Rect, w: number, h: number): Rect {
  const x = even(Math.max(0, Math.floor(rect.x)));
  const y = even(Math.max(0, Math.floor(rect.y)));

  return {
    x,
    y,
    w: even(Math.min(w, Math.ceil(rect.x + rect.w)) - x),
    h: even(Math.min(h, Math.ceil(rect.y + rect.h)) - y),
  };
}

// A path traced the other way round: under the non-zero rule it cuts a hole in the shape it sits in.
function reversed(commands: readonly PathCommand[]): PathCommand[] {
  const points: Array<[number, number]> = [];
  const segments: PathCommand[] = [];

  for (const command of commands) {
    if (command[0] === 'M' || command[0] === 'L') points.push([command[1], command[2]]);

    if (command[0] === 'C') points.push([command[5], command[6]]);

    if (command[0] !== 'Z') segments.push(command);
  }

  const out: PathCommand[] = [['M', ...(points.at(-1) as [number, number])]];

  for (let index = segments.length - 1; index >= 1; index--) {
    const segment = segments[index];
    const [x, y] = points[index - 1];

    if (segment[0] === 'C') out.push(['C', segment[3], segment[4], segment[1], segment[2], x, y]);

    if (segment[0] !== 'C') out.push(['L', x, y]);
  }

  out.push(['Z']);

  return out;
}

export function roundedRect(rect: Rect, radius: number): PathCommand[] {
  const r = Math.max(0, Math.min(radius, rect.w / 2, rect.h / 2));

  return maskShapeCommands({ type: 'rect', ...rect, radius: r }) as PathCommand[];
}

/** A ring `width` px wide centred on the edge of `rect`, its corners rounded by `radius`. */
export function ringPath(rect: Rect, width: number, radius: number): PathCommand[] {
  const half = width / 2;
  const inner = grow(rect, -half);

  return [...roundedRect(grow(rect, half), radius + half), ...reversed(roundedRect(inner, Math.max(0, radius - half)))];
}

/** A grey sprite of `w`×`h`: `path` filled, softened by `feather` (a 10-90 % ramp in px). */
export function spriteUrl(w: number, h: number, path: PathCommand[], feather: number): string {
  return maskUrl({ w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)), feather, path: encodeCommands(path) });
}

type TrackKey = 'cx' | 'cy' | 'w' | 'h';

function trackValues(rect: Rect): Record<TrackKey, number> {
  return { cx: rect.x + rect.w / 2, cy: rect.y + rect.h / 2, w: rect.w, h: rect.h };
}

function moveExpr(delay: number, duration: number, time: string): string {
  return easedProgressExpr({ fn: FOCUS_MOVE }, { delay, duration }, time);
}

/**
 * A step's region along the glide into it and, with `away`, the glide away from it: its centre and size as FFmpeg
 * expressions in `time`.
 */
export function trackExpr(step: LookStep, time: string, away = false): (key: TrackKey) => string {
  const here = trackValues(step.rect);
  const from = trackValues(step.from ?? step.rect);
  const leave = away ? step.leave : null;
  const to = trackValues(leave?.to ?? step.rect);
  const into = step.from ? moveExpr(step.start, step.glide, time) : '';
  const out = leave ? moveExpr(leave.at, leave.span, time) : '';

  return (key) => {
    const terms = [
      fmt(from[key]),
      ...(into && here[key] !== from[key] ? [`${fmt(here[key] - from[key])}*(${into})`] : []),
      ...(out && to[key] !== here[key] ? [`${fmt(to[key] - here[key])}*(${out})`] : []),
    ];

    return terms.join('+');
  };
}

/** The region's scale over `time`: the settle's spring and the lift's rise, both coming back as it is left. */
export function scaleExpr(look: ResolvedFocusLook, step: LookStep, ramp: number, time: string): string {
  function progress(fn: CurveFn, delay: number, duration: number): string {
    return easedProgressExpr({ fn }, { delay, duration }, time);
  }

  const back = step.leave ? `*(1-${progress(FOCUS_MOVE, step.leave.at, FOCUS_UNSETTLE)})` : '';
  const settle = `${fmt(FOCUS_SETTLE_GAIN * look.settle)}*(${progress(settleBounce, step.arrive, FOCUS_SETTLE_SPAN)})`;
  const rise = `${fmt(look.lift.scale - 1)}*(${progress(FOCUS_ENTRY, step.arrive, ramp * LIFT_RAMP_SHARE)})`;
  const terms = [...(look.settle > 0 ? [settle + back] : []), ...(look.lift.scale > 1 ? [rise + back] : [])];

  return ['1', ...terms].join('+');
}
