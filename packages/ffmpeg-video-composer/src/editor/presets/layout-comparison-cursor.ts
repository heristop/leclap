// The cursor of a comparison pane (`panes[i].cursor`): drawn on the pane's capture right after its trim, at the
// section rate, before the slow motion, the fit, the hold, the zoom and an overview's split. Every later step then
// treats it as part of the capture: the slow motion slows it, the hold freezes it, the zoom magnifies it, and in a
// wipe each side keeps its own, so the reveal shows the visible side's. The canvas is the capture itself, so the track
// needs no mapping, and the sprite is sized so that once fitted it reads at the pane size of a walkthrough's.

import type { FilterGraphChain } from '../../core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import { fmt } from '../../core/motion/hermite';
import { cursorBlocked, drawCursor } from './layout-walkthrough-cursor';
import type { CursorEnv } from './layout-cursor-canvas';
import type { PanePlace } from './layout-comparison-focus';
import type { LayoutEnv } from './layout-env';

/** The pane's cursor host: its clip is the comparison's window, its labels `cmp_k<pane>_`. */
function paneCursorEnv(layout: ComparisonLayout, index: number, env: LayoutEnv): CursorEnv {
  return { ...env, duration: layout.duration, owner: `comparison pane ${index}`, prefix: `cmp_k${index}_` };
}

/**
 * The chains that trim the pane's capture `label` to the comparison's window at the section rate and draw its cursor
 * on it, and the label they end on; null when the pane has no cursor or it cannot be drawn (an advisory says why, and
 * the pane keeps its own chain).
 */
export function paneCursorLegs(
  layout: ComparisonLayout,
  place: PanePlace,
  env: LayoutEnv,
  label: string
): { chains: FilterGraphChain[]; out: string } | null {
  const index = place.index;
  const cursor = layout.panes[index].cursor;

  // Hidden: nothing drawn and nothing said, like a walkthrough's.
  if (!cursor || cursor.visible === false) return null;

  const host = paneCursorEnv(layout, index, env);
  const { fit, size } = place;

  if (cursorBlocked(cursor, host, fit !== null && size !== null) || fit === null || size === null) return null;

  const canvas = {
    map: { x: 0, y: 0, scale: 1 },
    ratio: 1 / fit.scale,
    fitScale: fit.scale,
    size,
    trimFrom: layout.panes[index].trim?.from ?? 0,
  };
  const [picture, out] = [`cmp_u${index}`, `cmp_v${index}`];
  const drawn = drawCursor(cursor, canvas, host, picture, out);

  if (!drawn) return null;

  const head: FilterGraphChain = {
    inputs: [label],
    filters: [
      { type: 'trim', value: `start=${fmt(canvas.trimFrom)}:duration=${fmt(layout.duration)}` },
      { type: 'setpts', value: 'PTS-STARTPTS' },
      { type: 'fps', value: String(env.fps) },
    ],
    outputs: [picture],
  };

  return { chains: [head, ...drawn], out };
}
