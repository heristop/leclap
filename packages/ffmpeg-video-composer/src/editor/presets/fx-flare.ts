// fx "flare": a lens flare (schemas/fx-light.schemas.ts for the fields). A soft halo, a hot core and an
// anamorphic streak sit at `origin`; 3-5 ghost discs sit on the line from the source through the target
// centre (centre + k * (centre - source), k from slightly behind the centre to the mirror point), so as the
// source drifts they slide the opposite way, scaled by k. Everything is a compile-time sprite (a gaussian
// disc for the halo, core and streak, a bokeh disc per ghost) placed by per-frame overlay expressions on the
// eased pass progress; the streak is the disc stretched by one static scale (and turned by one static
// rotate). Light stays inside its target: the kit clips the layers to it.
//
// Each piece is ONE clip of a whole pass period (`every`): fade in fast, ease out slowly, transparent for
// the rest, then looped `passes - 1` more times, so a repeating flare costs the same graph as a single one
// and the rest between passes is exactly empty (alpha 0 leaves the picture byte-identical). Reduced
// motion: one still faint core, faded in and out over the window.

import type { Filter, FilterGraphChain } from '@/core/types';
import { fmt } from '@/core/motion/hermite';
import { WARM_WHITE } from './fx-color';
import { hexOf, mix, rgbOf, type Rgb } from './fx-light-kit';
import { alphaScale, centredAt, even, fadeIn, fadeOut, rampOf } from './fx-marks';
import { passProgress, type FxContext, type FxEffect, type FxLayer } from './fx-kit';
import type { SpriteSpec } from './fx-sprites';

type Ctx = FxContext<'flare'>;

/** Share of a pass spent fading in (at least 4 frames); the rest is an eased decay. */
export const RISE = 0.2;
/** The still core of reduced motion: this faint, at most. */
export const REDUCED_ALPHA = 0.12;

const WHITE: Rgb = [255, 255, 255];
const GHOST_TINTS: Rgb[] = [
  [255, 176, 96],
  [120, 168, 255],
  [255, 120, 190],
  [140, 255, 200],
  [255, 214, 120],
];
/** Where the ghosts sit: centre + k * (centre - source). 1 is the point reflection of the source. */
const GHOST_FROM = -0.25;
const GHOST_TO = 1;
/** Sprite side (px) of the disc the streak is stretched from. */
const STREAK_SPRITE = 64;
/**
 * How the peak is split where the pieces stack: halo, streak and core all sit on the source, so they share
 * the peak's transmittance (their composite is the peak, not their sum). A ghost takes its own share.
 */
const HALO_SHARE = 0.2;
const STREAK_SHARE = 0.3;
const CORE_SHARE = 0.5;
const GHOST_SHARE = 0.4;
/** Closer than this to the target centre (share of the short side) the ghosts would stack on the core: none. */
const GHOST_MIN_REACH = 0.15;

/** The part of the peak a piece carries so that `share`'s worth of its transmittance composes to the peak. */
function stacked(peak: number, share: number): number {
  return peak > 0 ? (1 - (1 - peak) ** share) / peak : share;
}

export interface FlarePiece {
  kind: 'halo' | 'core' | 'streak' | 'ghost';
  /** Centre in target px at the start of the pass, and its travel over the pass. */
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  /** On-screen size in px (the streak before its turn). */
  w: number;
  h: number;
  /** Share of the flare's peak alpha. */
  alpha: number;
  color: string;
  /** Streak turn, degrees (screen convention: 0 = right, 90 = down). */
  angle: number;
  /** Ghost radius and edge softness in px (bokeh sprites). */
  radius: number;
  soft: number;
}

function colorOf(fx: Ctx): Rgb {
  return rgbOf(fx.color) ?? (rgbOf(WARM_WHITE) as Rgb);
}

function piece(kind: FlarePiece['kind'], fields: Partial<FlarePiece>): FlarePiece {
  return {
    kind,
    cx: 0,
    cy: 0,
    dx: 0,
    dy: 0,
    w: 2,
    h: 2,
    alpha: 1,
    color: '#FFFFFF',
    angle: 0,
    radius: 0,
    soft: 0,
    ...fields,
  };
}

// The source's seeded defaults, all drawn up front in a fixed order whatever is authored:
// origin x, y, drift x, y, streak length, angle, ghost count, then size and shade per ghost.
function draws(fx: Ctx): number[] {
  return Array.from({ length: 7 + 2 * 5 }, () => fx.random());
}

interface GhostLine {
  count: number;
  source: [number, number];
  drift: [number, number];
  color: Rgb;
}

// The ghosts on the line through the target centre, from their seeded sizes and shades (r[7...]).
function ghostsOf(fx: Ctx, r: number[], line: GhostLine): FlarePiece[] {
  const { w, h } = fx.target;
  const short = Math.max(2, Math.min(w, h));
  const { count, color } = line;
  const [mx, my] = [w / 2, h / 2];
  const [ox, oy] = line.source;
  const [dx, dy] = line.drift;
  const share = stacked(fx.peak, GHOST_SHARE);

  if (Math.hypot(mx - ox, my - oy) < GHOST_MIN_REACH * short) return [];

  return Array.from({ length: count }, (_, i): FlarePiece => {
    const k = count > 1 ? GHOST_FROM + ((GHOST_TO - GHOST_FROM) * i) / (count - 1) : GHOST_TO;
    const radius = Math.max(1, short * (0.05 + 0.07 * r[7 + 2 * i]));
    const soft = Math.max(1, radius * 0.35);
    const side = even(2 * (radius + soft) + 2);

    return piece('ghost', {
      cx: mx + k * (mx - ox),
      cy: my + k * (my - oy),
      dx: -k * dx,
      dy: -k * dy,
      w: side,
      h: side,
      radius,
      soft,
      alpha: share * (1 - 0.1 * i - 0.1 * r[8 + 2 * i]),
      color: hexOf(mix(color, GHOST_TINTS[i % GHOST_TINTS.length], 0.35)),
    });
  });
}

/** The flare as pieces in target px, drawn bottom to top; computed once per context (no draw at paint time). */
export function flarePlan(fx: Ctx): FlarePiece[] {
  const g = fx.graphic;
  const r = draws(fx);
  const { w, h } = fx.target;
  const short = Math.max(2, Math.min(w, h));
  const origin = g.origin ?? { x: 0.14 + r[0] * 0.2, y: 0.14 + r[1] * 0.2 };
  const drift = g.drift ?? { x: 0.1 + r[2] * 0.08, y: 0.04 + r[3] * 0.06 };
  const streak = g.streak ?? 0.5 + r[4] * 0.25;
  const angle = g.angle ?? (r[5] - 0.5) * 16;
  const count = g.ghosts ?? 3 + Math.floor(r[6] * 3);
  const [ox, oy] = [origin.x * w, origin.y * h];
  const [dx, dy] = [drift.x * w, drift.y * h];
  const color = colorOf(fx);
  const tint = hexOf(color);
  const base = { cx: ox, cy: oy, dx, dy };
  const halo = even(short * 0.9);
  const core = even(short * 0.3);
  const long = even(Math.max(4, streak * w));
  const thick = even(Math.max(4, short * 0.05));
  const ghosts = ghostsOf(fx, r, { count, source: [ox, oy], drift: [dx, dy], color });

  return [
    piece('halo', { ...base, w: halo, h: halo, alpha: stacked(fx.peak, HALO_SHARE), color: tint }),
    ...(streak < 0.02
      ? []
      : [piece('streak', { ...base, w: long, h: thick, alpha: stacked(fx.peak, STREAK_SHARE), color: tint, angle })]),
    ...ghosts,
    piece('core', {
      ...base,
      w: core,
      h: core,
      alpha: stacked(fx.peak, CORE_SHARE),
      color: hexOf(mix(color, WHITE, 0.6)),
    }),
  ];
}

/** Seconds a pass spends fading in (at least 4 frames, never past the pass). */
export function riseOf(fx: Ctx): number {
  return Math.min(fx.duration / 2, Math.max(rampOf(fx), RISE * fx.duration));
}

/** The pass envelope `tau` seconds in: linear in over `riseOf`, then the square of a linear fade out. */
export function pulseAt(fx: Ctx, tau: number): number {
  const rise = riseOf(fx);

  if (tau <= 0 || tau >= fx.duration) return 0;

  if (tau < rise) return tau / rise;

  return (1 - (tau - rise) / (fx.duration - rise)) ** 2;
}

function spriteOf(p: FlarePiece): SpriteSpec {
  const color = p.color.slice(1).toLowerCase();

  if (p.kind === 'ghost') {
    return { kind: 'bokeh', w: p.w, h: p.h, radius: p.radius, halo: p.soft, peak: 1, color };
  }

  const side = p.kind === 'streak' ? STREAK_SPRITE : p.w;

  return { kind: 'disc', w: side, h: side, sigma: side / 6, color };
}

// The piece's still shape on screen: the streak is stretched (and turned) from its square sprite.
function shapeFilters(fx: Ctx, p: FlarePiece): Filter[] {
  if (p.kind !== 'streak') return [];

  const turn = (p.angle * Math.PI) / 180;
  const stretch: Filter = { type: 'scale', value: `${p.w}:${p.h}` };

  if (p.angle === 0 || !fx.has('rotate')) return [stretch];

  const a = fmt(turn);

  return [stretch, { type: 'rotate', value: `a=${a}:ow=rotw(${a}):oh=roth(${a}):c=0x${p.color.slice(1)}@0` }];
}

function clipChain(fx: Ctx, input: string, p: FlarePiece, out: string): FilterGraphChain {
  const rise = riseOf(fx);
  const frames = Math.round(fx.every * fx.frame.fps);
  const clip = frames;
  const again: Filter[] = fx.passes > 1 ? [{ type: 'loop', value: `loop=${fx.passes - 1}:size=${clip}:start=0` }] : [];
  const filters: Filter[] = [
    { type: 'format', value: 'rgba' },
    { type: 'fps', value: String(fx.frame.fps) },
    { type: 'trim', value: `end_frame=${clip}` },
    { type: 'setpts', value: `PTS-STARTPTS+${fmt(fx.at)}/TB` },
    ...alphaScale(fx.peak * p.alpha),
    ...shapeFilters(fx, p),
    fadeIn(fx, fx.at, rise),
    ...fadeOut(fx, fx.at + rise, fx.duration - rise, 2),
    ...again,
  ];

  return { inputs: [input], filters, outputs: [out] };
}

function layerOf(fx: Ctx, p: FlarePiece, index: number, travel: string): FxLayer | null {
  const input = fx.sprite(`${p.kind}${index}`, spriteOf(p));
  const label = `${fx.prefix}fl${index}`;

  if (!input) return null;

  return {
    chains: [clipChain(fx, input, p, label)],
    label,
    ...centredAt(`${fmt(p.cx)}+${fmt(p.dx)}*(${travel})`, `${fmt(p.cy)}+${fmt(p.dy)}*(${travel})`),
  };
}

// Reduced motion: the core alone, still and faint, faded in then out over the whole window.
function still(fx: Ctx, core: FlarePiece | undefined): FxLayer[] | null {
  const input = core ? fx.sprite('core0', spriteOf(core)) : null;
  const label = `${fx.prefix}fl0`;
  const half = (fx.end - fx.at) / 2;

  if (!input || !core) return null;

  const filters: Filter[] = [
    { type: 'format', value: 'rgba' },
    { type: 'fps', value: String(fx.frame.fps) },
    { type: 'trim', value: `start=0:end=${fmt(fx.end - fx.at)}` },
    { type: 'setpts', value: `PTS-STARTPTS+${fmt(fx.at)}/TB` },
    ...alphaScale(Math.min(REDUCED_ALPHA, fx.peak)),
    fadeIn(fx, fx.at, half),
    ...fadeOut(fx, fx.at + half, half),
  ];

  return [{ chains: [{ inputs: [input], filters, outputs: [label] }], label, ...centredAt(core.cx, core.cy) }];
}

function lower(fx: Ctx): FxLayer[] | null {
  if (!fx.has('scale')) return null;

  const pieces = flarePlan(fx);

  if (fx.reduced) return still(fx, pieces.at(-1));

  const travel = passProgress(fx);
  const layers = pieces.flatMap((p, i) => {
    const layer = layerOf(fx, p, i, travel);

    return layer ? [layer] : [];
  });

  return layers.length === pieces.length ? layers : null;
}

export const FLARE: FxEffect<'flare'> = { lower };
