// The comparison's hold: the frame at `hold.at` frozen for `hold.for` seconds with `loop` (`tpad` is not in the device
// build), the stream renumbered after it. A pane's cursor with `hold: "fade"` is drawn after it (layout-comparison-cursor.ts).

import type { Filter } from '../../core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { comparisonTimeline } from '../../core/layout/comparison-timeline';
import type { LayoutEnv } from './layout-env';

export function holdFilters(layout: ComparisonLayout, env: Pick<LayoutEnv, 'fps' | 'missing'>): Filter[] {
  if (!layout.hold) return [];

  const { holdFrames, holdStartFrame } = comparisonTimeline(layout, env.fps);

  if (env.missing?.has('loop')) return [];

  return [
    // start+1: FFmpeg's loop freezes the frame just before `start` (same on 6.0 and 9.0), and hold.at is that frame.
    { type: 'loop', value: `loop=${holdFrames}:size=1:start=${holdStartFrame + 1}` },
    { type: 'setpts', value: `N/(${env.fps}*TB)` },
  ];
}

/** Whether pane `index`'s cursor is drawn on the held picture and fades over it (`cursor.hold: "fade"`). */
export function fadesOnHold(layout: ComparisonLayout, index: number, env: Pick<LayoutEnv, 'missing'>): boolean {
  return layout.hold !== undefined && layout.panes[index].cursor?.hold === 'fade' && !env.missing?.has('loop');
}
