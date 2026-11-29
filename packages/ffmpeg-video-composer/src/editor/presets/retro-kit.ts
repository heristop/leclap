// Building blocks of the retro looks (retro-looks.ts): number formatting, the stateless per-step hash,
// gated drawboxes, tone curves, the gate weave, the exposure flicker, seeded noise and the halation glow.
// Everything here is an on-device filter; anything time-driven reads `t`, never a random state.

import type { Filter } from '@/core/types';
import { engineGraph } from '../utils/filter-graph';

export function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Rounds to an integer away from zero at .5 on both sides (Math.round(-0.5) is -0). */
export function roundPx(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value)) + 0;
}

/** fract(sin(i·k)·43758.5453): a stateless per-step hash in [0, 1) that FFmpeg's evaluator can compute. */
export function hash(step: string, k: number): string {
  return `mod(sin(${step}*${k})*43758.5453,1)`;
}

export type BoxSpec = { x: string | number; y: string; w: string; h: string; c: string; enable?: string };

export function drawbox({ x, y, w, h, c, enable }: BoxSpec): Filter {
  return {
    type: 'drawbox',
    values: { x, y, w, h, c, t: 'fill', ...(enable !== undefined && { enable: `'${enable}'` }) },
  };
}

export function windowGate(cycle: number, from: number, to: number): string {
  return `between(mod(t,${round(cycle)}),${round(from)},${round(to)})`;
}

/** A colour with its alpha scaled (`white@0.4` at 0.5 → `white@0.2`). */
export function fade(color: string, amount: number): string {
  if (amount === 1) return color;

  const [name, alpha] = color.split('@');

  return `${name}@${round(Number(alpha) * amount)}`;
}

// ---------------------------------------------------------------------------
// Tone curves: per-channel points that share their x positions
// ---------------------------------------------------------------------------

export type Points = Array<[number, number]>;
export type Curves = { r: Points; g: Points; b: Points };

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/** `from` moved toward `to` by `amount` (0 = from, 1 = to; above 1 extrapolates), clamped to 0..1. */
export function mixPoints(from: Points, to: Points, amount: number): Points {
  return from.map(([x, y], i) => [x, round(clamp01(y + (to[i][1] - y) * amount))]);
}

/** The curves pulled toward the identity line by `1 - strength` (strength 1 = as designed). */
export function curvesAt(curves: Curves, strength: number): Curves {
  function toward(points: Points): Points {
    return mixPoints(
      points.map(([x]) => [x, x]),
      points,
      strength
    );
  }

  return { r: toward(curves.r), g: toward(curves.g), b: toward(curves.b) };
}

export function curvesFilter({ r, g, b }: Curves): Filter {
  function channel(points: Points): string {
    return points.map(([x, y]) => `${x}/${y}`).join(' ');
  }

  return { type: 'curves', value: `r='${channel(r)}':g='${channel(g)}':b='${channel(b)}'` };
}

// ---------------------------------------------------------------------------
// Noise, weave, flicker
// ---------------------------------------------------------------------------

/** Seeded temporal noise per yuv plane (strengths capped at FFmpeg's 100), or none when every plane is 0. */
export function noise(strengths: number[], seed: number): Filter[] {
  const parts = strengths.flatMap((s, plane) => {
    const value = Math.min(100, Math.round(s));

    return value > 0 ? [`c${plane}s=${value}`] : [];
  });

  return parts.length === 0 ? [] : [{ type: 'noise', value: `${parts.join(':')}:allf=t:all_seed=${seed}` }];
}

// Gate weave: a crop window that drifts slowly (two incommensurate sines) plus a small per-frame jump at the
// camera's cadence, clipped to the crop margin, then scaled back up by exactly that margin so the output
// geometry equals the input's. `exact=1` keeps 1-pixel steps on 4:2:0 input.
export function weave(opts: { margin: number; drift: number; jump: number; fps: number }): Filter[] {
  const { margin, drift, jump, fps } = opts;

  if (margin === 0) return [];

  const half = margin / 2;
  const step = `floor(t*${fps})`;
  const x = `${half}+${drift}*(0.6*sin(t*2.3)+0.4*sin(t*5.9+1.3))+${round(jump / 2)}*(${hash(step, 12.9898)}-0.5)`;
  const y = `${half}+${round(drift / 2)}*sin(t*1.7+0.4)+${jump}*(${hash(step, 78.233)}-0.5)`;

  return [
    {
      type: 'crop',
      value: `w=iw-${margin}:h=ih-${margin}:x='clip(${x},0,${margin})':y='clip(${y},0,${margin})':exact=1`,
    },
    { type: 'scale', value: `iw+${margin}:ih+${margin}` },
    // The non-uniform scale back would otherwise write a non-square SAR into the output.
    { type: 'setsar', value: '1' },
  ];
}

// Exposure flicker for `hue=b` (per-frame expression, added to luma): an irregular step every camera frame
// plus a slow breathing, both symmetric around the graded exposure.
export function flicker(step: number, breathe: number, fps: number): string {
  return `b='${step}*(${hash(`floor(t*${fps})`, 91.7)}-0.5)+${breathe}*sin(t*1.9)*sin(t*0.73)'`;
}

// ---------------------------------------------------------------------------
// Halation
// ---------------------------------------------------------------------------

/**
 * Halation: light that scatters back through the film base and glows around the highlights. A sub-graph on a
 * quarter-size copy (cheap at any frame size): keep only the highlights (luma above ~0.65), blur them wide and
 * lift them, then use that glow as the alpha of a flat tint, scale it back to the frame and lay it over the
 * picture. An alpha overlay, not a blend, so the picture never leaves yuv and a frame that is not exactly
 * `width`×`height` still renders. Needs split, alphamerge and overlay.
 */
export function halation(opts: {
  opacity: number;
  sigma: number;
  /** The glow colour as limited-range yuv. */
  tint: [number, number, number];
  width: number;
  height: number;
}): Filter {
  const [y, u, v] = opts.tint;

  return {
    type: 'split',
    graph: engineGraph([
      {
        // One pixel format through the glow: an `auto` overlay would otherwise negotiate yuva/444 for the rest
        // of the chain (about 4× the glow's own cost).
        filters: [
          { type: 'format', value: 'yuv420p' },
          { type: 'split', value: '2' },
        ],
        outputs: ['look.pic', 'look.src'],
      },
      {
        inputs: ['look.src'],
        filters: [
          { type: 'scale', value: 'iw/4:ih/4' },
          { type: 'lutyuv', value: "y='clip((val-165)*3,0,255)':u=128:v=128" },
          { type: 'gblur', value: `sigma=${round(opts.sigma)}:planes=1` },
          // The wide blur spreads the highlights thin: lift the glow back before using it as alpha.
          { type: 'lutyuv', value: "y='clip(val*3,0,255)'" },
          { type: 'split', value: '2' },
        ],
        outputs: ['look.tint', 'look.alpha'],
      },
      { inputs: ['look.tint'], filters: [{ type: 'lutyuv', value: `y=${y}:u=${u}:v=${v}` }], outputs: ['look.flat'] },
      {
        inputs: ['look.flat', 'look.alpha'],
        filters: [
          { type: 'alphamerge' },
          { type: 'lutyuv', value: `a='val*${round(opts.opacity)}'` },
          { type: 'scale', value: `${opts.width}:${opts.height}` },
        ],
        outputs: ['look.glow'],
      },
      { inputs: ['look.pic', 'look.glow'], filters: [{ type: 'overlay', value: 'format=yuv420' }] },
    ]),
  };
}
