// fx "zoom-blur": a radial zoom blur hit (schemas/fx-surface.schemas.ts for the fields).
//
// A copy of the target region (a kit tap) is split into `samples` + 1 streams. The first is the picture as it
// is; copy k is zoomed about `center` by 1 + strength × k / samples × hit(t), an exact sub-pixel zoom
// (zoom-exact.ts, centre-cropped back to the region's size), where hit(t) is 1 for the first ZOOM_BLUR_HOLD of
// each pass (a streak held long enough to read) and eased to 0 by its end. The copies are blended onto the
// picture one by one (a running mean, weights in zoom-blur-blend.ts): the sharp picture weighs most and the
// copies fade with their zoom, so the nearest-to-centre pixels (which barely move) stay sharp while the edges
// streak and the ghosts trail off. `smear` adds a `tmix` over that many extra frames (it runs the whole window, ungated,
// so a pass never averages in stale frames of the previous one). The blurred picture is overlaid on the plain
// one only inside each pass's hit, so rest and gap frames are the untouched picture, chroma included.
//
// Cost: `samples` exact zooms of the region per frame, whatever `repeat` is (one chain per copy: the hit is a
// per-frame expression, not a run of windows). Local clock: the exact zoom restamps its input from 0, so
// `t` inside the chains is the time since the window start; the layer's section time is restored at the end.
// Absent under reduced motion; skipped without zoompan, scale or blend (on-device allowlist: all of them,
// tmix too, and without tmix there is simply no smear).

import type { Filter, FilterGraphChain } from '@/core/types';
import { parseEasing } from '@/core/motion/easing';
import { easedProgressExpr, fmt } from '@/core/motion/hermite';
import { exactZoomFilterObjects, ZOOM_TIME } from '@/core/motion/zoom-exact';
import { ZOOM_BLUR_MAX_SAMPLES } from '../../schemas/fx-surface.schemas';
import type { FxContext, FxEffect, FxLayer } from './fx-kit';
import { fromWindow } from './fx-light-kit';
import { zoomBlurOpacities } from '@/core/motion/zoom-blur-blend';

const DEFAULT_SAMPLES = 4;
/** The share of a pass the hit holds at its peak before it eases out. */
export const ZOOM_BLUR_HOLD = 0.2;

export interface ZoomBlurLook {
  /** Extra scale of the outermost copy at the hit (0.1 = 10 %), intensity applied. */
  strength: number;
  samples: number;
  /** The zoom's centre in target px. */
  centre: { x: number; y: number };
  /** Extra frames the tmix averages during a pass. */
  smear: number;
}

// Context defaults, drawn in a fixed order: strength (the only one drawn, so tuning another field never shifts it).
export function zoomBlurLook(fx: FxContext<'zoom-blur'>): ZoomBlurLook {
  const g = fx.graphic;
  const strength = g.strength ?? 0.09 + fx.random() * 0.04;
  const centre = g.center ?? { x: 0.5, y: 0.5 };

  return {
    strength: strength * (g.intensity ?? 1),
    samples: Math.min(ZOOM_BLUR_MAX_SAMPLES, Math.max(1, g.samples ?? DEFAULT_SAMPLES)),
    centre: { x: centre.x * fx.target.w, y: centre.y * fx.target.h },
    smear: g.smear ?? 0,
  };
}

/** The span of a pass the hit eases out over: after its hold, until the end. */
function easeWindow(fx: Pick<FxContext<'zoom-blur'>, 'duration'>): { delay: number; duration: number } {
  const delay = fx.duration * ZOOM_BLUR_HOLD;

  return { delay, duration: fx.duration - delay };
}

/** The zoom of copy `k` (1-based) as an expression in ZOOM_TIME: 1 at rest, 1 + strength × k / samples at the hit. */
export function copyZoom(fx: FxContext<'zoom-blur'>, look: ZoomBlurLook, k: number): string {
  const time = fx.passes > 1 ? `mod(${ZOOM_TIME},${fmt(fx.every)})` : ZOOM_TIME;
  const progress = easedProgressExpr(parseEasing(fx.ease), easeWindow(fx), time);
  const reach = (look.strength * k) / look.samples;

  return `1+${fmt(reach)}*(1-(${progress}))`;
}

/**
 * The hit at section time `t` as a number, the same curve copyZoom writes as an expression (the preview reads
 * it): 1 for the first ZOOM_BLUR_HOLD of each pass, eased to 0 by its end, 0 before the first pass, between passes and after
 * the last.
 */
export function zoomBlurHit(
  fx: Pick<FxContext<'zoom-blur'>, 'at' | 'end' | 'every' | 'passes' | 'duration' | 'ease'>,
  t: number
): number {
  if (t < fx.at || t >= fx.end) return 0;

  const local = fx.passes > 1 ? (t - fx.at) % fx.every : t - fx.at;

  if (local >= fx.duration) return 0;

  const { delay, duration } = easeWindow(fx);

  if (local < delay) return 1;

  return 1 - parseEasing(fx.ease).fn((local - delay) / duration);
}

/** The view-centre pan that zooms about the point `centre` of a `size`-px axis, in the zoom expression's terms. */
function panAbout(centre: number, size: number, zoom: string): string {
  return `${fmt(centre - size / 2)}*((${zoom})-1)`;
}

function copyChain(fx: FxContext<'zoom-blur'>, look: ZoomBlurLook, k: number): FilterGraphChain {
  const p = fx.prefix;
  const { w, h } = fx.target;
  const zoom = copyZoom(fx, look, k);
  const move = { zoom, panX: panAbout(look.centre.x, w, zoom), panY: panAbout(look.centre.y, h, zoom) };
  const exact = exactZoomFilterObjects(move, { width: w, height: h, fps: fx.frame.fps, identityAtRest: true });

  return {
    inputs: [`${p}b${k}`],
    filters: [...exact, { type: 'settb', value: `1/${fx.frame.fps}` }],
    outputs: [`${p}z${k}`],
  };
}

/**
 * The overlay `enable` that shows the blurred picture only in each pass's hit (the clock is the local one: the
 * window start is 0). Mid-frame-safe bounds: a frame's timestamp never sits on the rounded edge.
 */
function inPass(fx: FxContext<'zoom-blur'>): string {
  const half = fmt(0.5 / fx.frame.fps);
  const time = fx.passes > 1 ? `mod(t+${half},${fmt(fx.every)})` : `(t+${half})`;

  return `lt(${time},${fmt(fx.duration)})`;
}

/** The ungated tmix: it takes in every frame, so a pass never averages in stale frames of the previous one. */
function smearFilters(fx: FxContext<'zoom-blur'>, look: ZoomBlurLook): Filter[] {
  if (look.smear === 0 || !fx.has('tmix')) return [];

  return [{ type: 'tmix', value: `frames=${look.smear + 1}` }];
}

function lower(fx: FxContext<'zoom-blur'>): FxLayer[] | null {
  if (fx.reduced) return [];

  if (!fx.has('zoompan') || !fx.has('scale') || !fx.has('blend')) return null;

  const look = zoomBlurLook(fx);

  if (look.strength <= 0) return [];

  const p = fx.prefix;
  const copies = Array.from({ length: look.samples }, (_, i) => i + 1);
  const forks = [`${p}b0`, `${p}pl`, ...copies.map((k) => `${p}b${k}`)];
  const start: FilterGraphChain = {
    inputs: [`${p}tap`],
    filters: [
      fromWindow(fx),
      { type: 'setpts', value: `N/(${fx.frame.fps}*TB)` },
      { type: 'split', value: String(forks.length) },
    ],
    outputs: forks,
  };
  const base: FilterGraphChain = {
    inputs: [`${p}b0`],
    filters: [{ type: 'settb', value: `1/${fx.frame.fps}` }],
    outputs: [`${p}a0`],
  };
  // A running mean at the opacities of zoom-blur-blend.ts: the sharp picture weighs most, the copies fade with k.
  const opacities = zoomBlurOpacities(look.samples);
  const blends = copies.map((k): FilterGraphChain => ({
    inputs: [`${p}a${k - 1}`, `${p}z${k}`],
    filters: [{ type: 'blend', value: `all_mode=normal:all_opacity=${opacities[k - 1]}:shortest=1` }],
    outputs: [`${p}a${k}`],
  }));
  // The blurred picture (smeared) goes over the plain one only inside a pass's hit: everywhere else the layer is
  // the untouched picture (the zoom copies round-trip the chroma, so they must not show at rest).
  const plain: FilterGraphChain = {
    inputs: [`${p}pl`],
    filters: [{ type: 'settb', value: `1/${fx.frame.fps}` }],
    outputs: [`${p}pn`],
  };
  const smeared: FilterGraphChain = {
    inputs: [`${p}a${look.samples}`],
    filters: [...smearFilters(fx, look), { type: 'settb', value: `1/${fx.frame.fps}` }],
    outputs: [`${p}sm`],
  };
  const finish: FilterGraphChain = {
    inputs: [`${p}pn`, `${p}sm`],
    filters: [
      { type: 'overlay', value: `x=0:y=0:shortest=1:enable='${inPass(fx)}'` },
      { type: 'setpts', value: `PTS+${fmt(fx.at)}/TB` },
    ],
    outputs: [`${p}zb`],
  };

  return [
    {
      chains: [start, base, ...copies.map((k) => copyChain(fx, look, k)), ...blends, plain, smeared, finish],
      label: `${p}zb`,
      x: '0',
      y: '0',
      taps: [`${p}tap`],
    },
  ];
}

export const ZOOM_BLUR: FxEffect<'zoom-blur'> = { lower };
