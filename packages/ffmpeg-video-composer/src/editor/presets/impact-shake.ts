// The camera shake of the `impact` graphic (impact-spec.ts): a windowed crop-and-rescale of the frame whose offset
// wanders on a decaying envelope, laid over the untouched frame only while a hit plays. The picture moves a few
// pixels and punches in by the same few; outside the windows the overlay is disabled, so rest frames are
// byte-identical to the source. Filters: split, crop, scale, setsar, overlay (all on-device). Absent under
// reduced motion. The camera sugar (section.camera) cannot do this: its shake runs over the whole section.

import type { Filter, FilterGraphChain } from '@/core/types';
import { seededRandom } from '@/core/determinism/hash';
import { fmt } from '@/core/motion/hermite';
import { IMPACT_SPAN, impactEvery } from './impact-spec';
import type { ImpactRequest } from './sugar-context';

/** Wander, in Hz: fast enough to read as a hit, slow enough to survive 24 fps. */
const SHAKE_HZ = 9;
/** Peak offset as a share of the frame width at intensity 1. */
const SHAKE_REACH = 0.014;
/** The frame lands in the format the rest of the sub-graphs pin (fx-kit's OPAQUE). */
const OPAQUE: Filter = { type: 'format', value: 'yuv420p' };

function onGrid(seconds: number, fps: number): number {
  return Math.round(seconds * fps) / fps;
}

interface Window {
  at: number;
  hit: number;
  every: number;
  end: number;
}

/** When the hits play, on the frame grid; null when `until` leaves no frame. */
function windowOf(request: ImpactRequest): Window | null {
  const { graphic: g, ctx } = request;
  const at = onGrid(request.at, ctx.fps);
  const hit = Math.max(2, Math.round(IMPACT_SPAN * ctx.fps)) / ctx.fps;
  const every = Math.max(hit, onGrid(impactEvery(g), ctx.fps));
  const last = at + ((g.repeat ?? 1) - 1) * every + hit;
  const end = request.until === undefined ? last : Math.min(last, onGrid(request.until, ctx.fps));

  return end > at ? { at, hit, every, end } : null;
}

/** The offset of the crop window: `reach` px of wander on a decaying envelope, a seeded phase per axis. */
function offsets(request: ImpactRequest, time: Window, reach: number): [string, string] {
  const random = seededRandom(request.seed);
  const [phaseX, phaseY] = [random() * 2 * Math.PI, random() * 2 * Math.PI];
  const local = `mod(t-${fmt(time.at)},${fmt(time.every)})`;
  const decay = `pow(max(0,1-${local}/${fmt(time.hit)}),2)`;

  function wander(fn: string, phase: number, rate: number): string {
    return `${reach}+${reach}*${decay}*${fn}(${local}*${fmt(rate)}*2*PI+${fmt(phase)})`;
  }

  return [wander('sin', phaseX, SHAKE_HZ), wander('cos', phaseY, SHAKE_HZ * 0.8)];
}

/** The shake of one impact graphic as a sub-graph, or nothing (reduced motion, intensity 0, a window with no frame). */
export function lowerImpactShake(request: ImpactRequest): Filter[] {
  const { graphic: g, ctx, index } = request;
  const intensity = g.intensity ?? 1;
  const time = windowOf(request);

  if ((ctx.motion?.energy ?? 1) === 0 || intensity === 0 || !time) return [];

  const [width, height] = ctx.scale.split(':').map(Number);
  // Even, so the cropped frame keeps its chroma grid; at least 2 px, so a small frame still moves.
  const reach = Math.max(1, Math.round((width * SHAKE_REACH * intensity) / 2)) * 2;
  const [x, y] = offsets(request, time, reach);
  const p = `imp${index}_`;
  const local = `mod(t-${fmt(time.at)},${fmt(time.every)})`;
  const enable = `enable='between(t,${fmt(time.at)},${fmt(time.end)})*lt(${local},${fmt(time.hit)})'`;
  const graph: FilterGraphChain[] = [
    { filters: [OPAQUE, { type: 'split', value: '2' }], outputs: [`${p}m`, `${p}r`] },
    {
      inputs: [`${p}r`],
      filters: [
        { type: 'trim', value: `end=${fmt(time.end)}` },
        { type: 'crop', value: `${width - 2 * reach}:${height - 2 * reach}:'${x}':'${y}'` },
        { type: 'scale', value: `${width}:${height}` },
        { type: 'setsar', value: '1' },
      ],
      outputs: [`${p}s`],
    },
    { inputs: [`${p}m`, `${p}s`], filters: [{ type: 'overlay', value: `0:0:eof_action=pass:${enable}` }] },
  ];

  return [{ type: 'graph', graph }];
}
