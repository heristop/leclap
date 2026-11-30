// The `impact` graphic as the graphics table (graphics.ts) sees it: one hit expanded into the existing
// primitives. A chromatic split, a zoom-blur pulse and a 2-frame strobe flash are ordinary fx graphics, appended
// to the section's list by `withImpactParts` so the dispatcher lowers them (and pools the strobes of the section
// into one pulse train); the camera shake is the graphic's own `render`, handed to the compile path
// (SugarContext.masks.shakes, editor/presets/impact-shake.ts). Deliberately tiny: this module sits in the
// browser's eager load, the lowerings do not.

import type { Section } from '../../core/types';
import { resolvedTimes } from '../../core/timing/seconds';
import type { Graphic } from '../../schemas/graphics.schemas';
import { FX_PRIMITIVES } from '../../schemas/fx.schemas';
import { FX_PASS_REST, fxTiming } from './fx-spec';
import type { Base, Frame, GraphicEnv, GraphicWindow, Of, Spec } from './graphics-spec';

type Impact = Of<'impact'>;

/** The pass the hits follow: the zoom-blur's (the longest part), scaled by energy like any fx pass. */
const PASS = FX_PRIMITIVES['zoom-blur'].defaults;

/** Seconds one hit takes at motion energy 1: the zoom-blur's default pass. */
const HIT_SECONDS = PASS.duration;

/** Seconds from the first hit's start to the end of the last one (energy 1, for the motion timeline). */
export function impactSpan(g: Impact): number {
  const every = Math.max(HIT_SECONDS, PASS.period, g.every ?? HIT_SECONDS + FX_PASS_REST);

  return ((g.repeat ?? 1) - 1) * every + HIT_SECONDS;
}

/** The strobe's share of the impact intensity: its own default (0.8) at intensity 1. */
const FLASH_SHARE = 0.8;

/** The split of the chromatic part, as a share of the frame's short side (the primitive's own default is 0.008-0.014). */
const SPLIT = 0.012;
/** Degrees the split's axis tilts from horizontal; it alternates sign from one hit to the next. */
const TILT = 8;

/** Id of the flash part of the impact graphic at `index` (the shake finds it to warn when it is dropped). */
export function impactFlashId(index: number): string {
  return `impact${index}_flash`;
}

/**
 * The timing every part of a hit shares: the zoom-blur's own (fx-spec.ts), so the parts and the shake start on
 * the same frame and end together at any motion energy, whatever `every` and `duration` the energy scaling bumps.
 */
export function impactTiming(g: Impact, fps: number, energy: number) {
  const { at, until } = resolvedTimes(g);

  return fxTiming({ effect: 'zoom-blur', repeat: g.repeat, every: g.every }, at ?? 0, until, fps, energy);
}

/**
 * The fx graphics a hit expands to: a chromatic split, a zoom-blur pulse and a 2-frame flash, all on the whole
 * frame with the hit's own `at`, `repeat`, `every` and `until`, and its intensity. Empty at intensity 0 or when
 * `until` leaves no frame.
 *
 * The chromatic split is one part per hit: a repeating chromatic keeps its picture copy over the whole span, the
 * gaps between hits included, and that copy is not bit-exact (a 1-level chroma rounding), whereas a part per hit
 * leaves the frames between hits byte-identical to the source. Its split is fixed (not drawn from the part's own
 * seed), so every hit of one impact reads the same.
 */
export function impactParts(g: Impact, fps: number, energy: number, index = 0): Graphic[] {
  const intensity = g.intensity ?? 1;
  const time = impactTiming(g, fps, energy);

  if (intensity === 0 || !time) return [];

  const { until } = resolvedTimes(g);
  const { at, every } = time;
  const timing = { type: 'fx', target: 'frame', at, until, repeat: g.repeat, every, above: g.above ?? true };
  const splits = Array.from({ length: time.passes }, (_, k) => ({
    type: 'fx',
    effect: 'chromatic',
    target: 'frame',
    at: at + k * every,
    until,
    above: timing.above,
    intensity,
    shift: SPLIT,
    angle: k % 2 === 0 ? TILT : -TILT,
  }));

  return [
    ...splits,
    { ...timing, effect: 'zoom-blur', intensity },
    // Two frames is the shortest pass the strobe takes, so the flash is lit for two frames.
    {
      ...timing,
      id: impactFlashId(index),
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
export function withImpactParts(section: Section, fps: number, energy: number): Section {
  const graphics = (section as { graphics?: Graphic[] }).graphics ?? [];
  const parts = graphics.flatMap((g, index) => (g.type === 'impact' ? impactParts(g, fps, energy, index) : []));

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
