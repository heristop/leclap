import type { BeforeAfterLayout } from '../../schemas/layout.schemas';
import { trackExpr } from '../../core/motion/tracks';

// The eased edge of a wipe, shared by the before/after layout and the comparison wipe reveal.

export type WipeSpec = BeforeAfterLayout['wipe'];

/** The eased wipe edge, in px along its axis, rounded to an even pixel. */
export function wipeEdge(wipe: WipeSpec, span: number): string {
  const keys = [
    { t: wipe.at, v: 0 },
    { t: wipe.at + (wipe.duration ?? 1), v: 1, ease: wipe.ease ?? 'ease-in-out-cubic' },
  ];
  const progress = trackExpr(keys, 0);
  const reversed = wipe.direction === 'left' || wipe.direction === 'up';

  return `2*floor(${span}*(${reversed ? `1-(${progress})` : progress})/2)`;
}
