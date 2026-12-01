// fx "mosaic": the target's pixels collapse into square blocks (schemas/fx-surface.schemas.ts for the fields).
//
// A copy of the target region (a kit tap) is pixelated in 4:4:4 (colour at the luma's block resolution): padded
// to whole blocks with its edge pixels (a partial last block averages only the pixels under it), a downscale
// (`scale` flags=area, an average) and an upscale by the same factor (flags=neighbor), cropped back to the
// region: blocks of exactly N px. `scale`
// takes no per-frame expression, so an animated block size is a run of those pixelations, one per block size,
// one pixelation per distinct size, laid over the untouched tap in the sum of that size's mid-frame `enable` windows.
// The sizes are quantised to `steps` levels per pass, so the filter count stays bounded whatever the frame
// rate. Modes: `resolve` (blocks shrink to the sharp picture), `pixelate` (blocks grow over the first
// RAMP of the pass, then hold) and `hold` (one size over the whole window: a redaction). Outside the windows
// the tap is the untouched picture. Reduced motion: `resolve` is absent; `pixelate` and `hold` show their full
// blocks, still, so a redaction never un-hides. Skipped without `scale` (on-device allowlist: scale, crop,
// split, overlay, pad, format).

import { groupBy } from '@/core/array-compat';
import type { Filter, FilterGraphChain } from '@/core/types';
import { parseEasing } from '@/core/motion/easing';
import { fmt } from '@/core/motion/hermite';
import { mergeRuns, sampleSteps } from './graphics-spec';
import type { FxContext, FxEffect, FxLayer } from './fx-kit';
import { fromWindow } from './fx-light-kit';

/** Frames [from, to) in section seconds that draw blocks of `size` px. */
export interface MosaicRun {
  from: number;
  to: number;
  size: number;
}

/** Share of a `pixelate` pass the blocks take to grow; the rest holds the full blocks. */
const RAMP = 0.6;
/** Context default for `steps`. */
const STEPS = 6;
/** The smallest block that still reads as a block. */
const MIN_BLOCK = 2;

type Mode = 'resolve' | 'pixelate' | 'hold';

// Context defaults, drawn in a fixed order: block (always drawn, so tuning one field never shifts the others).
function lookOf(fx: FxContext<'mosaic'>): { peak: number; mode: Mode; steps: number } {
  const g = fx.graphic;
  const block = g.block ?? 0.06 + fx.random() * 0.04;
  const short = Math.min(fx.target.w, fx.target.h);
  const mode: Mode = g.mode ?? 'resolve';
  // A held or pixelating mosaic stays a still under reduced motion; resolve (pure motion) drops out.
  const still = fx.reduced && mode === 'pixelate' ? 'hold' : mode;

  return {
    peak: Math.max(MIN_BLOCK, Math.round(block * short * (g.intensity ?? 1))),
    mode: still,
    steps: g.steps ?? STEPS,
  };
}

/** One pass: block size per frame, quantised to `steps` levels on the eased curve. */
function passRuns(fx: FxContext<'mosaic'>, start: number, mode: Mode, peak: number, steps: number): MosaicRun[] {
  const curve = parseEasing(fx.ease).fn;
  const frames = sampleSteps(start, fx.duration, fx.frame.fps);
  const ramp = mode === 'pixelate' ? Math.max(1, frames.length * RAMP) : frames.length;

  return frames.map((frame, i) => {
    const level = Math.min(steps - 1, Math.floor((i * steps) / ramp));
    const grow = mode === 'pixelate' && i >= ramp ? peak : Math.round(peak * curve((level + 1) / steps));
    const size = mode === 'pixelate' ? grow : Math.round(peak * (1 - curve(level / steps)));

    return { from: frame.from, to: Math.min(frame.to, fx.end), size };
  });
}

/** The block size over the whole window, as runs sharing a size, sharp stretches (under 2 px) dropped, none when absent (the preview reads it). */
export function mosaicRuns(fx: FxContext<'mosaic'>): MosaicRun[] {
  const { peak, mode, steps } = lookOf(fx);

  if ((fx.graphic.intensity ?? 1) <= 0 || (fx.reduced && mode === 'resolve')) return [];

  if (mode === 'hold') return [{ from: fx.at, to: fx.end, size: peak }];

  // Merged per pass: a pass ending on the size the next one starts with must not bridge the gap between them.
  return Array.from({ length: fx.passes }, (_, k) => fx.at + k * fx.every)
    .filter((start) => start < fx.end)
    .flatMap((start) =>
      mergeRuns(
        passRuns(fx, start, mode, peak, steps).filter((run) => run.from < run.to),
        (run) => String(run.size)
      )
    )
    .filter((run) => run.size >= MIN_BLOCK);
}

/** A pad strip: the last row/column of `from` (a `crop`), stretched over the pad, laid at `at` beside the picture. */
interface Strip {
  crop: string;
  stretch: string;
  canvas: string;
  at: string;
}

function extend(p: string, from: string, strip: Strip): FilterGraphChain[] {
  const { crop, stretch, canvas, at } = strip;

  return [
    { inputs: [from], filters: [{ type: 'split', value: '2' }], outputs: [`${p}0`, `${p}1`] },
    { inputs: [`${p}0`], filters: [{ type: 'pad', value: `${canvas}:0:0` }], outputs: [`${p}p`] },
    {
      inputs: [`${p}1`],
      filters: [
        { type: 'crop', value: crop },
        { type: 'scale', value: `${stretch}:flags=neighbor` },
      ],
      outputs: [`${p}s`],
    },
    // 4:4:4 end to end: the default overlay format would drop the colour back to 4:2:0.
    { inputs: [`${p}p`, `${p}s`], filters: [{ type: 'overlay', value: `${at}:format=yuv444` }], outputs: [`${p}d`] },
  ];
}

/**
 * `from` padded to whole blocks, the pad filled with the picture's edge pixels so a partial last block averages
 * only the pixels under it: [chains, label of the padded picture].
 */
function padded(fx: FxContext<'mosaic'>, size: number, p: string, from: string): [FilterGraphChain[], string] {
  const { w, h } = fx.target;
  const [pw, ph] = [Math.ceil(w / size) * size, Math.ceil(h / size) * size];
  const right =
    pw === w
      ? []
      : extend(`${p}r`, from, {
          crop: `1:${h}:${w - 1}:0`,
          stretch: `${pw - w}:${h}`,
          canvas: `${pw}:${h}`,
          at: `${w}:0`,
        });
  const afterRight = right.length === 0 ? from : `${p}rd`;
  const bottom =
    ph === h
      ? []
      : extend(`${p}b`, afterRight, {
          crop: `${pw}:1:0:${h - 1}`,
          stretch: `${pw}:${ph - h}`,
          canvas: `${pw}:${ph}`,
          at: `0:${h}`,
        });

  return [[...right, ...bottom], bottom.length === 0 ? afterRight : `${p}bd`];
}

/** One pixelation of the tap `from` at block `size`, laid over it in each of the size's windows: [chains, label]. */
function pixelate(
  fx: FxContext<'mosaic'>,
  size: number,
  windows: MosaicRun[],
  n: number,
  from: string
): [FilterGraphChain[], string] {
  const { w, h } = fx.target;
  const p = `${fx.prefix}m${n}`;
  const half = 0.5 / fx.frame.fps;
  const [cols, rows] = [Math.ceil(w / size), Math.ceil(h / size)];
  // Mid-frame bounds: a frame's timestamp never sits on the rounded edge of a window.
  const enable = windows.map((run) => `between(t,${fmt(run.from - half)},${fmt(run.to - half)})`).join('+');
  // The blocks are cut in 4:4:4 so the colour keeps the luma's block resolution (4:2:0 would halve it).
  const [edges, whole] = padded(fx, size, `${p}e`, `${p}f`);
  const blocks: Filter[] = [
    { type: 'scale', value: `${cols}:${rows}:flags=area` },
    { type: 'scale', value: `${cols * size}:${rows * size}:flags=neighbor` },
    { type: 'crop', value: `${w}:${h}:0:0` },
  ];

  return [
    [
      { inputs: [from], filters: [{ type: 'split', value: '2' }], outputs: [`${p}a`, `${p}b`] },
      { inputs: [`${p}b`], filters: [{ type: 'format', value: 'yuv444p' }], outputs: [`${p}f`] },
      ...edges,
      { inputs: [whole], filters: blocks, outputs: [`${p}p`] },
      {
        inputs: [`${p}a`, `${p}p`],
        filters: [{ type: 'overlay', value: `0:0:enable='${enable}'` }],
        outputs: [`${p}o`],
      },
    ],
    `${p}o`,
  ];
}

function lower(fx: FxContext<'mosaic'>): FxLayer[] | null {
  if (!fx.has('scale')) return null;

  const p = fx.prefix;
  const runs = mosaicRuns(fx);

  if (runs.length === 0) return [];

  const start: FilterGraphChain = { inputs: [`${p}tap`], filters: [fromWindow(fx)], outputs: [`${p}ms`] };
  // One pixelation per distinct size (its overlay is on in all of that size's windows): the filter count
  // is bounded by `steps` whatever `repeat` is, instead of growing with every pass.
  const bySize = groupBy(runs, (run) => run.size);
  const chains = [...bySize].reduce<{ chains: FilterGraphChain[]; label: string }>(
    (acc, [size, windows], n) => {
      const [next, label] = pixelate(fx, size, windows, n, acc.label);

      return { chains: [...acc.chains, ...next], label };
    },
    { chains: [start], label: `${p}ms` }
  );

  return [{ chains: chains.chains, label: chains.label, x: '0', y: '0', taps: [`${p}tap`] }];
}

export const MOSAIC: FxEffect<'mosaic'> = { lower };
