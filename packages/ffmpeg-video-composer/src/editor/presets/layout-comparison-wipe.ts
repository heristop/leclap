// The `comparison` wipe reveal: both panes share one rect, and the after is laid over the before inside it. The after
// is padded to twice its width, cropped at the eased edge and overlaid onto the before at pane size, so the padding
// never reaches the frame; the edge sweeps right to left, uncovering the after from the right, with a divider on it
// while it moves. Each pane has run its own redact, trim, fit, zoom and hold before; the composed pane is rounded
// once, then placed by one overlay.

import type { FilterGraphChain } from '@/core/types';
import type { Rect, Size } from '@/core/layout/comparison-geometry';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { comparisonTimeline, comparisonWipe } from '../../core/layout/comparison-timeline';
import { fmt } from '../../core/motion/hermite';
import { relabel, roundedChains, type PaneBuild } from './layout-comparison-corners';
import type { LayoutEnv } from './layout-env';
import { wipeEdge } from './wipe-edge';
import { wipeRefusal } from '../../core/layout/comparison-wipe-refusal';

const DIVIDER = { color: '#FFFFFF', width: 4 };

/** A wipe needs one shared region and one capture size: per-pane rects or differing declared sizes refuse it. */
export function assertWipeable(layout: ComparisonLayout, sizes?: ReadonlyArray<Size | null>): void {
  const refusal = wipeRefusal(layout, sizes);

  if (refusal) throw new Error(`[${refusal.code}] ${refusal.message}`);
}

/** The after (`after`) composed over the before (`before`) at pane size, under the label `out`. */
export function wipeChains(args: {
  layout: ComparisonLayout;
  rect: Rect;
  env: LayoutEnv;
  before: string;
  after: string;
  out: string;
}): FilterGraphChain[] {
  const { layout, rect, env, before, after, out } = args;
  const sweep = comparisonWipe(layout, env.fps) ?? { at: 0, duration: 1 / env.fps };
  const edge = wipeEdge({ at: sweep.at, duration: sweep.duration, direction: 'left' }, rect.w);
  const { w, h } = rect;
  const width = DIVIDER.width;
  const total = comparisonTimeline(layout, env.fps).total;
  // Half-open, unlike between(): at the sweep end (the poster time of a short hold) the edge is at the pane's left
  // and an inclusive window would leave a sliver of divider there.
  const enable = `enable='gte(t,${fmt(sweep.at)})*lt(t,${fmt(sweep.at + sweep.duration)})'`;

  return [
    {
      inputs: [after],
      filters: [
        { type: 'pad', value: `w=${2 * w}:h=${h}:x=0:y=0` },
        { type: 'crop', value: `w=${w}:h=${h}:x='${edge}':y=0` },
      ],
      outputs: ['cmp_wa'],
    },
    {
      inputs: [before, 'cmp_wa'],
      filters: [{ type: 'overlay', value: `x='${edge}':y=0:eof_action=repeat` }],
      outputs: ['cmp_wb'],
    },
    {
      filters: [{ type: 'color', value: `c=${env.color(DIVIDER.color)}:s=${width}x${h}:r=${env.fps}:d=${fmt(total)}` }],
      outputs: ['cmp_wd'],
    },
    {
      inputs: ['cmp_wb', 'cmp_wd'],
      filters: [{ type: 'overlay', value: `x='${edge}-${width / 2}':y=0:${enable}` }],
      outputs: [out],
    },
  ];
}

// The composed pane: both panes wiped, or the one that resolved, rounded once when a pane asks for corners.
function composedPane(builds: ReadonlyArray<PaneBuild | null>, layout: ComparisonLayout, rect: Rect, env: LayoutEnv) {
  const [before, after] = builds;
  const radius = Math.max(...layout.panes.map((pane) => pane.radius ?? 0));
  const rounded = radius > 0 && env.missing?.has('alphamerge') !== true;
  const out = rounded ? 'cmp_qw' : 'cmp_wp';
  const only = before ?? after;
  const inner =
    before && after
      ? [
          ...before.chains,
          ...after.chains,
          ...wipeChains({ layout, rect, env, before: before.pad, after: after.pad, out }),
        ]
      : (only?.chains ?? []).map((chain) => relabel(chain, only?.pad ?? '', out));

  if (!rounded) return { chains: inner, pad: out };

  return roundedChains({ radius, rect, tag: 'w' }, inner, env);
}

/** The one placed entry of a wipe: the composed pane, at the after's place (the before's when the after is absent). */
export function wipePlaced<C>(
  builds: ReadonlyArray<PaneBuild | null>,
  contexts: readonly C[],
  args: { layout: ComparisonLayout; rect: Rect; env: LayoutEnv }
): Array<{ build: PaneBuild; ctx: C }> {
  const build = composedPane(builds, args.layout, args.rect, args.env);

  return [{ build, ctx: contexts[builds[1] ? 1 : 0] }];
}
