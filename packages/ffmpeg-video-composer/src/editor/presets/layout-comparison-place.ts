// Where each pane of a comparison sits on the frame, and how its capture (or the window of a close-up) is fitted into it.

import type { Filter } from '@/core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import {
  comparisonOrientation,
  comparisonRects,
  containFit,
  type Rect,
  type Size,
} from '@/core/layout/comparison-geometry';
import { cropWindow, fillsPane } from '@/core/layout/comparison-crop';
import { cover, type LayoutEnv } from './layout-env';
import { coverFit, type PanePlace } from './layout-comparison-focus';

type Pane = ComparisonLayout['panes'][number];

/** What the pane geometry reads of the host: the frame, the probed capture sizes and the build's filters. */
export type PlaceEnv = Pick<LayoutEnv, 'width' | 'height' | 'fps' | 'sizes' | 'missing'>;

export function knownSize(pane: Pane, index: number, env: PlaceEnv): Size | null {
  const probed = env.sizes?.[index];

  if (probed) return probed;

  if (pane.size === undefined) return null;

  return { w: pane.size[0], h: pane.size[1] };
}

/** The scale and the letterbox of a pane at its place. */
export function fitFilters({ size, rect, fit, cover: covers }: PanePlace, letterbox: string): Filter[] {
  if (covers) return cover(rect.w, rect.h);

  if (!fit || !size) {
    return [
      { type: 'scale', value: `${rect.w}:${rect.h}:force_original_aspect_ratio=decrease:force_divisible_by=2` },
      { type: 'setsar', value: '1' },
      { type: 'pad', value: `${rect.w}:${rect.h}:(ow-iw)/2:(oh-ih)/2:${letterbox}` },
    ];
  }

  return [
    { type: 'scale', value: `${fit.w}:${fit.h}:flags=lanczos` },
    { type: 'setsar', value: '1' },
    { type: 'pad', value: `${rect.w}:${rect.h}:${fit.x}:${fit.y}:${letterbox}` },
  ];
}

export function placeOf(layout: ComparisonLayout, index: number, rects: Rect[], env: PlaceEnv): PanePlace {
  const pane = layout.panes[index];
  const capture = knownSize(pane, index, env);
  const rect = rects[index];
  const crop = pane.crop ? cropWindow(pane.crop, rect, capture) : null;
  const cover = pane.fit === 'cover' || (crop !== null && fillsPane(crop, rect));
  const fitter = cover ? coverFit : containFit;
  const size = crop ? { w: crop.w, h: crop.h } : capture;

  return {
    index,
    rect,
    origin: rects[0],
    size,
    fit: size ? fitter(size, rect) : null,
    cover,
    accent: pane.accent,
    ...(crop && { crop }),
  };
}

/** Where each pane sits on the frame and how its capture is fitted into it. */
export function comparisonPlaces(layout: ComparisonLayout, env: PlaceEnv): PanePlace[] {
  const frame = { w: env.width, h: env.height };
  const sizes = layout.panes.map((pane, index) => knownSize(pane, index, env));
  const rects = comparisonRects(layout, frame, comparisonOrientation(layout, sizes, frame));

  return rects.map((_, index) => placeOf(layout, index, rects, env));
}
