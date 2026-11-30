// The `impact` graphic as the graphics table (graphics.ts) sees it: one hit expanded into the existing
// primitives. A chromatic split, a zoom-blur pulse and a one-frame strobe flash are ordinary fx graphics, appended
// to the section's list by `withImpactParts` so the dispatcher lowers them (and pools the strobes of the section
// into one pulse train); the camera shake is the graphic's own `render`, handed to the compile path
// (SugarContext.masks.shakes, editor/presets/impact-shake.ts). Deliberately tiny: this module sits in the
// browser's eager load, the lowerings do not.

import type { Section } from '../../core/types';
import { resolvedTimes } from '../../core/timing/seconds';
import type { Graphic } from '../../schemas/graphics.schemas';
import { FX_PASS_REST } from './fx-spec';
import type { Base, Frame, GraphicEnv, GraphicWindow, Of, Spec } from './graphics-spec';

type Impact = Of<'impact'>;

/** Seconds one hit takes: the longest of its parts (the zoom-blur pulse). */
export const IMPACT_SPAN = 0.45;

/** Seconds from one hit's start to the next (default: one hit plus the fx rest). */
export function impactEvery(g: Impact): number {
  return g.every ?? IMPACT_SPAN + FX_PASS_REST;
}

/** Seconds from the first hit's start to the end of the last one. */
export function impactSpan(g: Impact): number {
  return ((g.repeat ?? 1) - 1) * impactEvery(g) + IMPACT_SPAN;
}

/** The strobe's share of the impact intensity: its own default (0.8) at intensity 1. */
const FLASH_SHARE = 0.8;

/** The split of the chromatic part, as a share of the frame's short side (the primitive's own default is 0.008-0.014). */
const SPLIT = 0.012;
/** Degrees the split's axis tilts from horizontal; it alternates sign from one hit to the next. */
const TILT = 8;

/**
 * The fx graphics a hit expands to: a chromatic split, a zoom-blur pulse and a flash, all on the whole frame
 * with the hit's own `at`, `repeat`, `every` and `until`, and its intensity. Empty at intensity 0.
 *
 * The chromatic split is one part per hit: a repeating chromatic keeps its picture copy over the whole span, the
 * gaps between hits included, and that copy is not bit-exact (a 1-level chroma rounding), whereas a part per hit
 * leaves the frames between hits byte-identical to the source. Its split is fixed (not drawn from the part's own
 * seed), so every hit of one impact reads the same.
 */
export function impactParts(g: Impact, fps: number): Graphic[] {
  const intensity = g.intensity ?? 1;

  if (intensity === 0) return [];

  const { at, until } = resolvedTimes(g);
  const every = impactEvery(g);
  const timing = { type: 'fx', target: 'frame', at: at ?? 0, until, repeat: g.repeat, every, above: g.above ?? true };
  const splits = Array.from({ length: g.repeat ?? 1 }, (_, k) => ({
    type: 'fx',
    effect: 'chromatic',
    target: 'frame',
    at: (at ?? 0) + k * every,
    until,
    above: timing.above,
    intensity,
    shift: SPLIT,
    angle: k % 2 === 0 ? TILT : -TILT,
  }));

  return [
    ...splits,
    { ...timing, effect: 'zoom-blur', intensity },
    // Two frames is the shortest pass; the pulse is one frame wide (a width of 0.1 of the 10-frame minimum gap).
    {
      ...timing,
      effect: 'strobe',
      mode: 'flash',
      rate: 0.5,
      width: 0.1,
      duration: 2 / fps,
      intensity: intensity * FLASH_SHARE,
    },
  ] as Graphic[];
}

/** The section with the parts of its impact graphics appended to its graphics (indices of the authored ones hold). */
export function withImpactParts(section: Section, fps: number): Section {
  const graphics = (section as { graphics?: Graphic[] }).graphics ?? [];
  const parts = graphics.flatMap((g) => (g.type === 'impact' ? impactParts(g, fps) : []));

  return parts.length === 0 ? section : { ...section, graphics: [...graphics, ...parts] };
}

function render(g: Impact, window: GraphicWindow, env: GraphicEnv) {
  const site = env.site;
  const lower = site?.ctx.masks?.shakes;

  return site && lower ? lower({ graphic: g, ...window, seed: env.seed, ...site }) : [];
}

export function impactSpec(g: Impact, _frame: Frame, base: Base): Spec {
  return {
    ...base,
    duration: impactSpan(g),
    ease: 'linear',
    color: '#FFFFFF',
    above: g.above ?? true,
    holds: false,
    rects: () => [],
    render: (window, env) => render(g, window, env),
  };
}
