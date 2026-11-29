// The marks of a `comparison` pane that follow the picture: the veils of a `follow` spotlight and the `outline`.
// They are drawn on the pane's own chain, before the zoom (or after the fit when nothing zooms), for the whole
// hold, so they show before a delayed zoom and move with it. drawbox only; none when it is missing.

import type { Filter } from '@/core/types';
import type { ComparisonLayout } from '../../schemas/layout.schemas';
import type { Fit, Rect, Size } from '@/core/layout/comparison-geometry';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { fmt } from '@/core/motion/hermite';
import { boxes, withAlpha } from './graphics-spec';
import type { LayoutEnv } from './layout-env';
import {
  paneRect,
  paneTuple,
  sourceRect,
  SUPERSAMPLE,
  veils,
  type FocusPlan,
  type Note,
  type PanePlace,
} from './layout-comparison-focus';

const OUTLINE_THICKNESS = 3;

/** Where the marks of a pane are drawn: the stage its chain is at, and how a capture rect lands on it. */
interface Stage {
  size: Size;
  /** A capture rect on the stage. */
  map: (rect: Rect) => Rect;
  /** Stage px per output px, at zoom 1. */
  unit: number;
}

function scaled(rect: Rect, k: number): Rect {
  return { x: rect.x * k, y: rect.y * k, w: rect.w * k, h: rect.h * k };
}

function stageOf(place: PanePlace, fit: Fit, plan: FocusPlan | null): Stage {
  const pane = { w: place.rect.w, h: place.rect.h };

  if (plan?.frame === 'pane') {
    return {
      size: { w: SUPERSAMPLE * pane.w, h: SUPERSAMPLE * pane.h },
      map: (rect) => scaled(paneRect(rect, fit, place.size as Size), SUPERSAMPLE),
      unit: SUPERSAMPLE,
    };
  }

  if (plan && place.size !== null) {
    const size = place.size;

    return {
      size: { w: SUPERSAMPLE * size.w, h: SUPERSAMPLE * size.h },
      map: (rect) => scaled(rect, SUPERSAMPLE),
      unit: SUPERSAMPLE / fit.scale,
    };
  }

  return { size: pane, map: (rect) => paneRect(rect, fit, place.size as Size), unit: 1 };
}

function marksWanted(layout: ComparisonLayout, place: PanePlace): boolean {
  const drawn = layout.spotlight?.follow === true || layout.outline !== undefined;

  return drawn && layout.hold !== undefined && !place.cover && place.fit !== null;
}

/**
 * The marks that follow the picture, for one pane: the veils of a `follow` spotlight and the `outline`, drawn on
 * the pane's own chain before the zoom (or after the fit when nothing zooms), for the whole hold.
 */
export function followMarks(
  layout: ComparisonLayout,
  place: PanePlace,
  plan: FocusPlan | null,
  env: Pick<LayoutEnv, 'fps' | 'width' | 'height' | 'color' | 'missing'>,
  note: Note
): Filter[] {
  const { spotlight, outline } = layout;
  const veiled = spotlight?.follow === true;

  if (!marksWanted(layout, place)) return [];

  if (env.missing?.has('drawbox')) {
    note('[comparison_marks_unavailable] drawbox is absent from this FFmpeg build; no spotlight or outline');

    return [];
  }

  const stage = stageOf(place, place.fit as Fit, plan);
  const { holdStartFrame, holdFrames } = comparisonTimeline(layout, env.fps);
  const enable = `'between(t,${fmt(holdStartFrame / env.fps)},${fmt((holdStartFrame + holdFrames) / env.fps)})'`;
  const veiling = veiled ? veilMarks(spotlight, place, stage, env, enable) : [];
  const frame = outline ? outlineMark(outline, place, stage, env, enable) : [];

  return [...veiling, ...frame];
}

function veilMarks(
  spotlight: NonNullable<ComparisonLayout['spotlight']>,
  place: PanePlace,
  stage: Stage,
  env: Pick<LayoutEnv, 'color'>,
  enable: string
): Filter[] {
  const rect = sourceRect(paneTuple(spotlight, place.index), spotlight.space, place, spotlight.rects !== undefined);

  if (!rect) return [];

  const color = withAlpha(env.color(spotlight.color ?? '#000000'), spotlight.dim ?? 0.5);

  return boxes(veils({ x: 0, y: 0, ...stage.size }, stage.map(rect)), color, enable);
}

function outlineMark(
  outline: NonNullable<ComparisonLayout['outline']>,
  place: PanePlace,
  stage: Stage,
  env: Pick<LayoutEnv, 'color' | 'width' | 'height'>,
  enable: string
): Filter[] {
  const [x, y, w, h] = outline.rects[place.index];
  const hole = stage.map({ x, y, w, h });

  // drawbox reads a width or height under 1 px as the whole frame: a rect that small draws no outline.
  if (hole.w < 1 || hole.h < 1) return [];

  const px = Math.max(
    1,
    Math.round(((outline.thickness ?? OUTLINE_THICKNESS) * Math.max(env.width, env.height)) / 1280)
  );
  const color = env.color(outline.colors?.[place.index] ?? place.accent ?? '#ffffff');

  return [
    {
      type: 'drawbox',
      values: {
        x: fmt(hole.x),
        y: fmt(hole.y),
        w: fmt(hole.w),
        h: fmt(hole.h),
        color,
        t: String(Math.max(1, Math.round(px * stage.unit))),
        enable,
      },
    },
  ];
}
