// The rounded corners of the walkthrough screen (`geometry.radius`). The highlight box and the classic veils are drawn
// on the composed frame, so the corners are cut last: the finished frame, seen through a rounded plate the size of the fitted capture, is
// laid back on the untouched section frame. No letterbox is left round it. The mask is the size of the frame, not of the capture: a crop at an odd
// offset would shift the chroma of 4:2:0 video.

import type { FilterGraphChain } from '@/core/types';
import type { Rect } from '@/core/layout/comparison-geometry';
import type { WalkthroughLayout } from '../../schemas/layout-walkthrough.schemas';
import type { LayoutEnv } from './layout-env';
import { plateMask } from './layout-comparison-corners';

const P = 'wlk_k';

type Compose = (pane: FilterGraphChain[], last: FilterGraphChain) => FilterGraphChain[];

function square(canvas: string): Compose {
  return (pane, last) => [{ filters: [{ type: 'null' }], outputs: [canvas] }, ...pane, last];
}

function radiusOf(layout: WalkthroughLayout, env: LayoutEnv): number {
  const radius = layout.geometry?.radius ?? 0;

  if (radius <= 0 || env.missing?.has('alphamerge') !== true) return radius;

  env.warn?.(
    '[walkthrough_radius_unavailable] walkthrough pane: alphamerge is absent from this FFmpeg build; the corners stay square'
  );

  return 0;
}

/**
 * Composes the walkthrough frame: the section frame goes in on `canvas`, `pane` draws the picture and `last` lays it
 * on the canvas with its marks. With a radius, everything `last` drew is cut to the rounded `rect`.
 */
export function roundedScreen(layout: WalkthroughLayout, rect: Rect, env: LayoutEnv, canvas: string): Compose {
  const radius = radiusOf(layout, env);
  const plate =
    radius > 0
      ? env.input(`${P}_mask`, { url: `panel:w=${rect.w},h=${rect.h},r=${radius},c=ffffff,o=1`, still: true })
      : null;

  if (!plate) return square(canvas);

  const frame = { w: env.width, h: env.height };

  return (pane, last) => [
    { filters: [{ type: 'split', value: '2' }], outputs: [canvas, `${P}b`] },
    ...pane,
    { ...last, outputs: [`${P}f`] },
    ...plateMask({ plate, size: frame, at: rect, fps: env.fps }, { canvas: `${P}z`, out: `${P}m` }),
    { inputs: [`${P}f`, `${P}m`], filters: [{ type: 'alphamerge' }], outputs: [`${P}r`] },
    { inputs: [`${P}b`, `${P}r`], filters: [{ type: 'overlay', value: '0:0' }] },
  ];
}
