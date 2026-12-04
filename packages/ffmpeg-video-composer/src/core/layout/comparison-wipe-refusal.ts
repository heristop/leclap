// What refuses a comparison wipe, shared by the lowering (which throws) and validateLayouts (which reports): a wipe
// shows both captures in one pane, so it needs one shared region and one capture size.

import type { ComparisonLayout } from '../../schemas/layout.schemas';
import type { Size } from './comparison-geometry';

export interface WipeRefusal {
  code: 'comparison_wipe_rects' | 'comparison_wipe_sizes';
  message: string;
  hint: string;
}

type WipeLayout = Pick<ComparisonLayout, 'focus' | 'spotlight' | 'outline' | 'panes'>;

/** Per-pane focus, spotlight or outline rects: a wipe has one pane, so one region. */
export function wipeRegionRefusal(layout: WipeLayout): WipeRefusal | undefined {
  if (!layout.focus?.rects && !layout.spotlight?.rects && !layout.outline?.rects) return undefined;

  return {
    code: 'comparison_wipe_rects',
    message: 'a wipe shows both captures in one pane: give focus, spotlight and outline one rect, not per-pane rects',
    hint: 'Use focus.rect or spotlight.rect for the shared region, drop outline.rects, or drop reveal: "wipe".',
  };
}

/** Declared pane sizes that differ. Probed sizes (`sizes`) win: those that differ are comparison_source_mismatch. */
export function wipeSizeRefusal(layout: WipeLayout, sizes?: ReadonlyArray<Size | null>): WipeRefusal | undefined {
  if (sizes?.[0] && sizes[1]) return undefined;

  const [before, after] = layout.panes.map((pane) => pane.size);

  if (!before || !after || (before[0] === after[0] && before[1] === after[1])) return undefined;

  return {
    code: 'comparison_wipe_sizes',
    message: `a wipe lays one capture over the other, but the panes declare ${before.join('x')} and ${after.join('x')}`,
    hint: 'Record both captures at the same size and declare the same panes[].size, or drop reveal: "wipe".',
  };
}

/** The first refusal of a wipe layout (per-pane rects, then declared sizes that differ), or undefined. */
export function wipeRefusal(layout: WipeLayout, sizes?: ReadonlyArray<Size | null>): WipeRefusal | undefined {
  return wipeRegionRefusal(layout) ?? wipeSizeRefusal(layout, sizes);
}
