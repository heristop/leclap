import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { LayoutEnv } from '../../editor/presets/layout-env';
import { containFit, even, type Fit, type Rect, type Size } from './comparison-geometry';

// Pane geometry of the `walkthrough` section layout. Pure. Unlike a comparison's, the numbers are pixels of
// `frame`, as the walkthrough partial's variables are: at a bigger `global.resolution` they arrive already grown, with
// every other authored pixel (core/resolution-pixels.ts). Its sides are even. The pane sits `padding` from the sides, `top` below the
// frame top and `bottom` above its foot, unless `pane` fixes its size. Every key defaults to 0: the whole frame.

/** Where the pane sits on the frame. */
export function walkthroughRect(layout: WalkthroughLayout, frame: Size): Rect {
  const { padding = 0, top = 0, bottom = 0, pane } = layout.geometry ?? {};

  return {
    x: padding,
    y: top,
    w: even(pane?.[0] ?? frame.w - 2 * padding),
    h: even(pane?.[1] ?? frame.h - top - bottom),
  };
}

/** The capture size the fit reads: the probed one, else the declared `size` (never used to redact). */
function knownSize(layout: WalkthroughLayout, sizes: readonly (Size | null)[] | undefined): Size | null {
  const probed = sizes?.[0];

  if (probed) return { w: probed.w, h: probed.h };

  if (layout.size === undefined) return null;

  return { w: layout.size[0], h: layout.size[1] };
}

/** The pane, the capture size and its contain fit inside the pane (null fit: the size is unknown). */
export interface WalkthroughPlace {
  rect: Rect;
  size: Size | null;
  fit: Fit | null;
}

/** The capture itself on the frame, without the letterbox around it; the pane when the size is unknown. */
export function screenRect({ rect, fit }: WalkthroughPlace): Rect {
  return fit ? { x: rect.x + fit.x, y: rect.y + fit.y, w: fit.w, h: fit.h } : rect;
}

export function walkthroughPlace(
  layout: WalkthroughLayout,
  env: Pick<LayoutEnv, 'width' | 'height' | 'sizes'>
): WalkthroughPlace {
  const rect = walkthroughRect(layout, { w: env.width, h: env.height });
  const size = knownSize(layout, env.sizes);

  return { rect, size, fit: size ? containFit(size, rect) : null };
}
