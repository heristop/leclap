// fx "fisheye": a barrel distortion of the target (schemas/fx-surface.schemas.ts for the fields).
//
// A copy of the target region (a kit tap) goes through lenscorrection with positive k1/k2 (negative ones
// correct a barrel lens, so they pinch the picture instead), which samples beyond the region at its edges
// and leaves them empty. The result is cropped to the largest rectangle whose every pixel still samples
// inside the picture and scaled back up to the region, so no empty corner or background ever shows; the
// stronger the bulge, the more of the edges is cropped. The crop leans toward the lens axis, which stays
// put. The distorted copy is laid over the tap, with an `enable` window per pass when it repeats. It holds
// for the window and does not move, so reduced motion leaves it as is; skipped without lenscorrection (not
// in a device engine built before it joined the on-device allowlist).

import type { Filter, FilterGraphChain } from '@/core/types';
import { fmt } from '@/core/motion/hermite';
import type { FxContext, FxEffect, FxLayer } from './fx-kit';
import { even, fromWindow } from './fx-light-kit';

export interface FisheyePlan {
  /** The lens axis, as fractions of the target. */
  cx: number;
  cy: number;
  k1: number;
  k2: number;
  /** The magnification of the kept crop (target size over crop size). */
  zoom: number;
  /** The kept rectangle of the distorted picture, in target px. */
  crop: { x: number; y: number; w: number; h: number };
}

/** The growth of the sampling radius at the corner farthest from the axis, at strength 1 (before the crop). */
const BULGE = 1;
/** Pixels kept between the crop and the edge of the picture (bilinear taps one pixel further). */
const MARGIN = 2;
/** The largest zoom searched for (a degenerate target that never fits keeps its widest crop). */
const MAX_ZOOM = 8;

/** Where the distorted picture reads the target at pixel (x, y): lenscorrection's radial mapping. */
export function lensSource(plan: FisheyePlan, w: number, h: number, x: number, y: number): [number, number] {
  const ax = plan.cx * w;
  const ay = plan.cy * h;
  const dx = x - ax;
  const dy = y - ay;
  const r2 = ((dx * dx + dy * dy) * 4) / (w * w + h * h);
  const mult = 1 + r2 * plan.k1 + r2 * r2 * plan.k2;

  return [ax + dx * mult, ay + dy * mult];
}

function cropAt(w: number, h: number, cx: number, cy: number, zoom: number): FisheyePlan['crop'] {
  const cw = Math.min(w, even(w / zoom));
  const ch = Math.min(h, even(h / zoom));

  return { x: Math.round(cx * (w - cw)), y: Math.round(cy * (h - ch)), w: cw, h: ch };
}

function insideAll(plan: FisheyePlan, w: number, h: number): boolean {
  const { x, y, w: cw, h: ch } = plan.crop;
  const steps = 32;

  // Sampling grows with the distance from the axis, so the worst pixels of the crop sit on its boundary.
  return Array.from({ length: steps + 1 }, (_, i) => i / steps).every((u) =>
    [
      [x + u * cw, y],
      [x + u * cw, y + ch],
      [x, y + u * ch],
      [x + cw, y + u * ch],
    ].every(([px, py]) => {
      const [sx, sy] = lensSource(plan, w, h, px, py);

      return sx >= MARGIN && sx <= w - 1 - MARGIN && sy >= MARGIN && sy <= h - 1 - MARGIN;
    })
  );
}

/** The lens of a graphic: its axis (kept inside the picture) and the coefficients that grow the radius. */
function lensOf(fx: FxContext<'fisheye'>): Omit<FisheyePlan, 'zoom' | 'crop'> {
  const { w, h } = fx.target;
  const g = fx.graphic;
  // The one seeded default; centre and curve are fixed.
  const strength = (g.strength ?? 0.45 + fx.random() * 0.2) * (g.intensity ?? 1);
  // The axis stays a couple of pixels inside the picture: lenscorrection reads w·cx as a pixel, one past the last.
  const cx = Math.min(1 - (MARGIN + 1) / w, Math.max((MARGIN + 1) / w, g.center?.x ?? 0.5));
  const cy = Math.min(1 - (MARGIN + 1) / h, Math.max((MARGIN + 1) / h, g.center?.y ?? 0.5));
  const curve = g.curve ?? 0.35;

  // Normalised squared distance (1 at a corner of a centred axis) of the corner farthest from the axis.
  const far = Math.max(cx, 1 - cx) ** 2 * w * w + Math.max(cy, 1 - cy) ** 2 * h * h;
  const r2 = (far * 4) / (w * w + h * h);
  const growth = BULGE * strength;

  return { cx, cy, k1: (growth * (1 - curve)) / r2, k2: (growth * curve) / (r2 * r2) };
}

/** The smallest zoom (bisection) whose crop samples inside the picture. */
function fitZoom(fits: (zoom: number) => boolean): number {
  if (fits(1)) return 1;

  let [low, high] = [1, 1.5];

  // The reach grows without bound as the crop shrinks, so the bracket is found (capped for a degenerate target).
  while (!fits(high) && high < MAX_ZOOM) [low, high] = [high, high * 1.5];

  for (let i = 0; i < 24; i++) {
    const mid = (low + high) / 2;

    if (fits(mid)) high = mid;

    if (!fits(mid)) low = mid;
  }

  return high;
}

/** The lens and the crop it needs. */
export function fisheyePlan(fx: FxContext<'fisheye'>): FisheyePlan {
  const { w, h } = fx.target;
  const lens = lensOf(fx);
  function planAt(zoom: number): FisheyePlan {
    return { ...lens, zoom, crop: cropAt(w, h, lens.cx, lens.cy, zoom) };
  }

  const zoom = fitZoom((z) => insideAll(planAt(z), w, h));
  const plan = planAt(zoom);

  // The crop is rounded to even pixels: report the magnification it really gives.
  return { ...plan, zoom: w / plan.crop.w };
}

/**
 * The overlay's `enable` when the effect repeats: one mid-frame window per pass (a frame's timestamp never
 * sits on the rounded edge), summed so any pass being on turns the distortion on. Empty for a single pass,
 * where the kit's composite window is the whole gate.
 */
function passWindows(fx: FxContext<'fisheye'>): string {
  if (fx.passes <= 1) return '';

  const half = 0.5 / fx.frame.fps;

  return Array.from({ length: fx.passes }, (_, k) => fx.at + k * fx.every)
    .filter((start) => start < fx.end)
    .map((start) => `between(t,${fmt(start - half)},${fmt(start + fx.duration - half)})`)
    .join('+');
}

function lower(fx: FxContext<'fisheye'>): FxLayer[] | null {
  if (!fx.has('lenscorrection')) return null;

  if ((fx.graphic.intensity ?? 1) <= 0) return [];

  const { w, h } = fx.target;
  const plan = fisheyePlan(fx);
  const p = fx.prefix;
  const enable = passWindows(fx);
  const lens: Filter[] = [
    {
      type: 'lenscorrection',
      value: `cx=${fmt(plan.cx)}:cy=${fmt(plan.cy)}:k1=${fmt(plan.k1)}:k2=${fmt(plan.k2)}:i=bilinear`,
    },
    { type: 'crop', value: `${plan.crop.w}:${plan.crop.h}:${plan.crop.x}:${plan.crop.y}` },
    { type: 'scale', value: `${w}:${h}:flags=bicubic` },
  ];
  const chains: FilterGraphChain[] = [
    { inputs: [`${p}tap`], filters: [fromWindow(fx), { type: 'split', value: '2' }], outputs: [`${p}fa`, `${p}fb`] },
    { inputs: [`${p}fb`], filters: lens, outputs: [`${p}fz`] },
    {
      inputs: [`${p}fa`, `${p}fz`],
      filters: [{ type: 'overlay', value: enable === '' ? 'x=0:y=0' : `x=0:y=0:enable='${enable}'` }],
      outputs: [`${p}fo`],
    },
  ];

  return [{ chains, label: `${p}fo`, x: '0', y: '0', taps: [`${p}tap`] }];
}

export const FISHEYE: FxEffect<'fisheye'> = { lower };
