// The `comparison` wipe reveal: both panes share one rect, and the after is laid over the before inside it. The after
// is padded to twice the pane along the sweep axis, cropped at the eased edge and overlaid onto the before at pane
// size, so the padding never reaches the frame; the edge enters from `wipe.from` (default the right) and uncovers
// the after in its wake, with a shadow cast on the before, a divider on the edge and an optional handle riding it
// (comparison-wipe-chrome.ts). Each pane has run its own redact, trim, fit, zoom and hold before; the composed pane
// is rounded once, then placed by one overlay.

import type { FilterGraphChain } from '@/core/types';
import type { Rect, Size } from '@/core/layout/comparison-geometry';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { comparisonTimeline, comparisonWipe } from '../../core/layout/comparison-timeline';
import { wipeLook, type WipeLook } from '../../core/layout/comparison-wipe-options';
import { relabel, roundedChains, type PaneBuild } from './layout-comparison-corners';
import type { LayoutEnv } from './layout-env';
import { wipeEdge } from './wipe-edge';
import { wipeRefusal } from '../../core/layout/comparison-wipe-refusal';
import { dividerChains, handleChains, shadowChains, type Edge } from './comparison-wipe-chrome';

/** A wipe needs one shared region and one capture size: per-pane rects or differing declared sizes refuse it. */
export function assertWipeable(layout: ComparisonLayout, sizes?: ReadonlyArray<Size | null>): void {
  const refusal = wipeRefusal(layout, sizes);

  if (refusal) throw new Error(`[${refusal.code}] ${refusal.message}`);
}

// The eased edge in px along the sweep: from the pane's far side to 0 when the after enters from the right or the
// bottom, from 0 to the pane's size when it enters from the left or the top.
function edgeOf(look: WipeLook, rect: Rect, sweep: { at: number; duration: number }): string {
  const direction = { right: 'left', left: 'right', bottom: 'up', top: 'down' } as const;

  return wipeEdge(
    { at: sweep.at, duration: sweep.duration, direction: direction[look.from], ease: look.curve },
    look.horizontal ? rect.w : rect.h
  );
}

// The after padded and cropped at the edge, and where it is overlaid: the pad puts the after on the side it enters
// from, so the crop at the edge shows the after's own pixels from the edge on.
function afterPlacement(edge: Edge): { pad: string; crop: string; overlay: string } {
  const { look, rect, expr } = edge;
  const { w, h } = rect;

  if (look.horizontal) {
    return {
      pad: `w=${2 * w}:h=${h}:x=${look.rising ? w : 0}:y=0`,
      crop: `w=${w}:h=${h}:x='${expr}':y=0`,
      overlay: `x='${look.rising ? `${expr}-${w}` : expr}':y=0`,
    };
  }

  return {
    pad: `w=${w}:h=${2 * h}:x=0:y=${look.rising ? h : 0}`,
    crop: `w=${w}:h=${h}:x=0:y='${expr}'`,
    overlay: `x=0:y='${look.rising ? `${expr}-${h}` : expr}'`,
  };
}

// The shadow and handle as asked, or none (with a note) when the build has no fade or the segment no extra input.
function chrome(edge: Edge, env: LayoutEnv, labels: { shadow: string[]; handle: string[] }) {
  const fade = env.missing?.has('fade') !== true;
  const shadow = fade ? shadowChains(edge, env, labels.shadow) : null;
  const handle = fade ? handleChains(edge, env, labels.handle) : null;

  if (shadow && handle) return { fade, shadow, handle };

  const why = fade ? 'this segment takes no extra input' : 'fade is absent from this FFmpeg build';
  const asked = edge.look.shadow !== null || edge.look.handle !== null;

  if (asked) env.warn?.(`[comparison_wipe_degraded] ${why}: the wipe draws a plain divider, with no shadow or handle`);

  return { fade, shadow: [], handle: [] };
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
  const look = wipeLook(layout, { w: env.width, h: env.height });
  const edge: Edge = { expr: edgeOf(look, rect, sweep), look, rect, sweep };
  const total = comparisonTimeline(layout, env.fps).total;
  const placed = afterPlacement(edge);
  // Each layer is laid on the one before it: the shadow on the before, the after, the divider, the handle.
  const parts = chrome(edge, env, {
    shadow: [before, 'cmp_ws'],
    handle: [look.divider ? 'cmp_wv' : 'cmp_wb', 'cmp_wx'],
  });
  const chains: FilterGraphChain[] = [
    {
      inputs: [after],
      filters: [
        { type: 'pad', value: placed.pad },
        { type: 'crop', value: placed.crop },
      ],
      outputs: ['cmp_wa'],
    },
    ...parts.shadow,
    {
      inputs: [parts.shadow.length > 0 ? 'cmp_ws' : before, 'cmp_wa'],
      filters: [{ type: 'overlay', value: `${placed.overlay}:eof_action=repeat` }],
      outputs: ['cmp_wb'],
    },
    ...dividerChains(edge, { ...env, total, fade: parts.fade }, ['cmp_wb', 'cmp_wv']),
    ...parts.handle,
  ];
  const last = chains.length - 1;

  return chains.map((chain, index) => (index === last ? relabel(chain, chain.outputs?.[0] ?? '', out) : chain));
}

interface WipeArea {
  layout: ComparisonLayout;
  /** The pane both captures share. */
  rect: Rect;
  /** Where the wipe runs inside the pane (wipeBox): the fitted capture, or the whole pane. */
  box: Rect;
  /** The pane's letterbox colour, to pad the wiped box back to the pane. */
  letterbox: string;
  env: LayoutEnv;
}

// The wipe on the box: both panes cropped to it, wiped at its size, then padded back into the pane with the
// letterbox. A box that is the whole pane wipes the pane as it is.
function boxedWipe(area: WipeArea, before: string, after: string, out: string): FilterGraphChain[] {
  const { layout, rect, box, letterbox, env } = area;

  if (box.w === rect.w && box.h === rect.h) return wipeChains({ layout, rect, env, before, after, out });

  const crop = { type: 'crop', value: `w=${box.w}:h=${box.h}:x=${box.x}:y=${box.y}` };

  return [
    { inputs: [before], filters: [crop], outputs: ['cmp_wcb'] },
    { inputs: [after], filters: [crop], outputs: ['cmp_wca'] },
    ...wipeChains({ layout, rect: { ...box, x: 0, y: 0 }, env, before: 'cmp_wcb', after: 'cmp_wca', out: 'cmp_wbx' }),
    {
      inputs: ['cmp_wbx'],
      filters: [{ type: 'pad', value: `${rect.w}:${rect.h}:${box.x}:${box.y}:${letterbox}` }],
      outputs: [out],
    },
  ];
}

// The composed pane: both panes wiped, or the one that resolved, rounded once when a pane asks for corners.
function composedPane(builds: ReadonlyArray<PaneBuild | null>, area: WipeArea) {
  const { layout, rect, env } = area;
  const [before, after] = builds;
  const radius = Math.max(...layout.panes.map((pane) => pane.radius ?? 0));
  const rounded = radius > 0 && env.missing?.has('alphamerge') !== true;
  const out = rounded ? 'cmp_qw' : 'cmp_wp';
  const only = before ?? after;
  const inner =
    before && after
      ? [...before.chains, ...after.chains, ...boxedWipe(area, before.pad, after.pad, out)]
      : (only?.chains ?? []).map((chain) => relabel(chain, only?.pad ?? '', out));

  if (!rounded) return { chains: inner, pad: out };

  return roundedChains({ radius, rect, tag: 'w' }, inner, env);
}

/** The one placed entry of a wipe: the composed pane, at the after's place (the before's when the after is absent). */
export function wipePlaced<C>(
  builds: ReadonlyArray<PaneBuild | null>,
  contexts: readonly C[],
  area: WipeArea
): Array<{ build: PaneBuild; ctx: C }> {
  const build = composedPane(builds, area);

  return [{ build, ctx: contexts[builds[1] ? 1 : 0] }];
}
