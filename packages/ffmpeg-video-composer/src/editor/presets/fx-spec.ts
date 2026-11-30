// The `fx` graphic as the graphics table (graphics.ts) sees it: timing for the motion timeline and a
// `render` that hands the element to the compile path's fx lowering (editor/presets/fx.ts, reached through
// SugarContext.masks.effects). Deliberately tiny: this module sits in the browser's eager load, the effect
// modules do not.

import { FX_PRIMITIVES, type FxDefaults, type FxEffectName } from '../../schemas/fx.schemas';
import type { Base, Frame, GraphicEnv, GraphicWindow, Of, Spec } from './graphics-spec';

/** Passes after the first start `every` seconds apart (default: one pass plus a 1.2 s rest). */
export const FX_PASS_REST = 1.2;

/** One fx graphic's passes on the frame grid: where they start, how long each lasts, where the last one ends. */
export interface FxTiming {
  at: number;
  duration: number;
  passes: number;
  every: number;
  end: number;
}

function onGrid(seconds: number, fps: number): number {
  return Math.round(seconds * fps) / fps;
}

/**
 * The timing the dispatcher gives an fx graphic (editor/presets/fx.ts) and every effect that must line up with
 * one (the impact graphic's shake): the default duration scaled by 1/sqrt(energy, clamped to 0.5-2) unless
 * `duration` is authored, whole frames (two at least), `at` and `every` snapped to the grid, `every` never under the
 * pass or the primitive's `period`. Null when `until` leaves no frame.
 */
export function fxTiming(
  g: { effect: FxEffectName; duration?: number; repeat?: number; every?: number },
  at: number,
  until: number | undefined,
  fps: number,
  energy: number
): FxTiming | null {
  const defaults: FxDefaults = FX_PRIMITIVES[g.effect].defaults;
  const scaled = defaults.duration / Math.sqrt(Math.min(2, Math.max(0.5, energy || 1)));
  const duration = Math.max(2, Math.round((g.duration ?? scaled) * fps)) / fps;
  const start = onGrid(at, fps);
  const passes = g.repeat ?? 1;
  const every = Math.max(duration, defaults.period ?? 0, onGrid(g.every ?? duration + FX_PASS_REST, fps));
  const last = start + (passes - 1) * every + duration;
  const end = until === undefined ? last : Math.min(last, onGrid(until, fps));

  return end > start ? { at: start, duration, passes, every, end } : null;
}

/** Seconds from the first pass start to the end of the last one, before any energy scaling. */
export function fxSpan(g: Of<'fx'>): number {
  const duration = g.duration ?? FX_PRIMITIVES[g.effect].defaults.duration;
  const passes = g.repeat ?? 1;

  return (passes - 1) * (g.every ?? duration + FX_PASS_REST) + duration;
}

function render(g: Of<'fx'>, window: GraphicWindow, env: GraphicEnv) {
  const site = env.site;
  const lower = site?.ctx.masks?.effects;

  return site && lower ? lower({ graphic: g, ...window, seed: env.seed, ...site }) : [];
}

export function fxSpec(g: Of<'fx'>, _frame: Frame, base: Base): Spec {
  const text = typeof g.target === 'string' && g.target.startsWith('text:');

  return {
    ...base,
    duration: fxSpan(g),
    ease: g.ease ?? FX_PRIMITIVES[g.effect].defaults.ease,
    color: g.color ?? '#FFFFFF',
    above: g.above ?? text,
    holds: false,
    rects: () => [],
    render: (window, env) => render(g, window, env),
  };
}
