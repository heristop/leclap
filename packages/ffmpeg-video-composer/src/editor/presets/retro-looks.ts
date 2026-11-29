import type { Filter } from '@/core/types';
import type { MaskSugarContext } from './sugar-context';
import { parseScale } from './motion';
import { RETRO_LOOK_PRESETS, type RetroLookOptions, type RetroLookPreset } from '../../schemas/retro-look.schemas';
import {
  curvesAt,
  curvesFilter,
  flicker,
  halation,
  mixPoints,
  noise,
  round,
  roundPx,
  weave,
  type Curves,
} from './retro-kit';
import { BAND_ROLL, dust, headSwitch, scratches, trackingBand } from './retro-marks';

// Retro looks: vhs, vhs-tracking, super-8, old-film, tunable through `{ preset, strength, options }`
// (schemas/retro-look.schemas.ts). Every piece is an on-device filter (no geq/displace/eq/boxblur), every
// noise is seeded and every mark is placed from a fixed seed at compile time, so a render is reproducible.
//
// Where it goes, the grain is added before the blur and the tone curve: the blur clumps it like film grain
// instead of per-pixel digital noise, and the curve's flat toe and shoulder quieten it in the blacks and
// highlights, as film does. Marks (dust, scratches, tape tears) are drawn before the blur too.
//
// Options are multipliers of the designed values, and `strength` scales every component toward the
// untouched footage (a weave cannot be cross-faded without a double image, so the look is scaled rather
// than mixed). With no options and strength 1, each look lowers exactly as the bare preset always has.
//
// The film looks size their grain clump, grain strength, weave and halation to the frame (720p is the
// design size), so 1080p reads like 720p. VHS keeps its pixel sizes: a bare "vhs" is byte-identical at
// every size.

/** What the lowering reads of the section context: the frame size and the build's filters. */
export type LookContext = {
  scale?: string;
  masks?: Pick<MaskSugarContext, 'warn' | 'has'>;
};

const RETRO = new Set<string>(RETRO_LOOK_PRESETS);

export function isRetroLook(preset: string): preset is RetroLookPreset {
  return RETRO.has(preset);
}

/** The frame's short side over the 720p design size (1 without a context). */
function frameScale(ctx: LookContext | undefined): number {
  if (!ctx?.scale) return 1;

  const { w, h } = parseScale(ctx.scale);
  const short = Math.min(w, h);

  return short > 0 ? short / 720 : 1;
}

// ---------------------------------------------------------------------------
// VHS
// ---------------------------------------------------------------------------

const VHS_CURVES: Curves = {
  r: [
    [0, 0.06],
    [0.5, 0.52],
    [1, 0.94],
  ],
  g: [
    [0, 0.06],
    [0.5, 0.5],
    [1, 0.93],
  ],
  b: [
    [0, 0.1],
    [0.5, 0.5],
    [1, 0.88],
  ],
};

const TRACKING_CYCLE: Record<string, number> = { rare: 6, occasional: 2 * BAND_ROLL, constant: BAND_ROLL };

function vhs(preset: RetroLookPreset, o: RetroLookOptions, s: number): Filter[] {
  const tracking = o.tracking ?? (preset === 'vhs-tracking' ? 'occasional' : 'off');
  const bleed = (o.bleed ?? 1) * s;
  const tape = (o.noise ?? 1) * s;
  const chroma: Filter[] =
    bleed > 0 ? [{ type: 'gblur', value: `sigma=${round(5 * bleed)}:sigmaV=${round(0.6 * bleed)}:planes=6` }] : [];

  return [
    // Lifted blacks with a blue cast, a soft highlight roll-off, a slight red/blue misregistration.
    curvesFilter(curvesAt(VHS_CURVES, s)),
    { type: 'rgbashift', value: `rh=${roundPx(2 * s)}:bh=${roundPx(-s)}:edge=smear` },
    { type: 'hue', value: `s=${round(1 - 0.1 * s)}` },
    ...(o.headSwitch === false ? [] : headSwitch(5, s)),
    ...(tracking === 'off' ? [] : trackingBand(9, TRACKING_CYCLE[tracking], s)),
    // Tape resolution: luma and chroma noise on the yuv planes, a horizontal luma smear (it streaks the
    // noise) and a much wider chroma-only blur (planes=6: U and V), so colour bleeds past the edges.
    { type: 'format', value: 'yuv420p' },
    ...noise([18 * tape, 28 * tape, 28 * tape], 7),
    { type: 'gblur', value: `sigma=${round(1.5 * s)}:sigmaV=${round(0.25 * s)}:planes=1` },
    ...chroma,
  ];
}

// ---------------------------------------------------------------------------
// Film: super-8 and old-film share grain, grade, halation, vignette, weave and flicker
// ---------------------------------------------------------------------------

interface FilmPlan {
  /** Filters ahead of the grain (old film: desaturation and its marks). */
  head: Filter[];
  grain: number[];
  seed: number;
  blur: number;
  curves: Curves;
  /** Super 8's saturation: its `hue` also carries the flicker. Old film flickers on a `hue` of its own, last. */
  saturation?: number;
  vignette?: string;
  halation: { amount: number; tint: [number, number, number] };
  weave: { margin: number; drift: number; jump: number };
  flicker: { step: number; breathe: number };
  fps: number;
}

// The halation tints, as limited-range yuv: warm amber (super-8, sepia), silver (mono), cyan.
const AMBER: [number, number, number] = [210, 92, 162];
const SILVER: [number, number, number] = [230, 128, 128];
const CYAN: [number, number, number] = [210, 152, 108];

function halationFilters(plan: FilmPlan, k: number, ctx: LookContext | undefined): Filter[] {
  const masks = ctx?.masks;

  if (plan.halation.amount <= 0 || !masks || !ctx.scale) return [];

  const has = masks.has ?? (() => false);

  if (!['split', 'alphamerge', 'overlay'].every((filter) => has(filter))) {
    masks.warn(
      '[look] halation needs split, alphamerge and overlay, absent from this FFmpeg build: the glow is skipped'
    );

    return [];
  }

  const { w, h } = parseScale(ctx.scale);

  return [halation({ opacity: plan.halation.amount, sigma: 3.5 * k, tint: plan.halation.tint, width: w, height: h })];
}

function film(plan: FilmPlan, k: number, ctx: LookContext | undefined): Filter[] {
  const margin = Math.max(0, 2 * Math.round((plan.weave.margin * k) / 2));
  const { step, breathe } = plan.flicker;
  const flick = step > 0 || breathe > 0 ? flicker(step, breathe, plan.fps) : '';
  const saturation = plan.saturation === undefined ? '' : `s=${plan.saturation}`;
  const hue = [saturation, flick].filter(Boolean).join(':');
  const grain = noise(
    plan.grain.map((g) => g * k),
    plan.seed
  );

  return [
    ...plan.head,
    { type: 'format', value: 'yuv420p' },
    ...grain,
    ...(grain.length > 0 ? [{ type: 'gblur', value: `sigma=${round(plan.blur * k)}:planes=1` }] : []),
    curvesFilter(plan.curves),
    ...(saturation ? [{ type: 'hue', value: hue }] : []),
    ...halationFilters(plan, k, ctx),
    ...(plan.vignette ? [{ type: 'vignette', value: plan.vignette }] : []),
    ...weave({ margin, drift: round(plan.weave.drift * k), jump: round(plan.weave.jump * k), fps: plan.fps }),
    ...(!saturation && flick ? [{ type: 'hue', value: flick }] : []),
  ];
}

// Super 8: soft, warm, saturated reversal stock (dense blacks, golden highlights, blue pulled down). Warmth
// moves the red and blue curves away from the neutral (green) one.
const SUPER8_NEUTRAL: Curves['g'] = [
  [0, 0.01],
  [0.25, 0.21],
  [0.5, 0.53],
  [0.8, 0.85],
  [1, 0.95],
];
const SUPER8_RED: Curves['r'] = [
  [0, 0.03],
  [0.25, 0.28],
  [0.5, 0.65],
  [0.8, 0.95],
  [1, 1],
];
const SUPER8_BLUE: Curves['b'] = [
  [0, 0.02],
  [0.25, 0.14],
  [0.5, 0.36],
  [0.8, 0.6],
  [1, 0.74],
];

function super8(o: RetroLookOptions, s: number): FilmPlan {
  const grain = (o.grain ?? 1) * s;
  const warmth = o.warmth ?? 1;
  const motion = (o.weave ?? 1) * s;
  const flick = (o.flicker ?? 1) * s;
  const curves = {
    r: mixPoints(SUPER8_NEUTRAL, SUPER8_RED, warmth),
    g: SUPER8_NEUTRAL,
    b: mixPoints(SUPER8_NEUTRAL, SUPER8_BLUE, warmth),
  };

  return {
    head: [],
    grain: [20 * grain, 6 * grain, 6 * grain],
    seed: 11,
    blur: 0.9,
    curves: curvesAt(curves, s),
    saturation: round(1 + 0.3 * s),
    vignette: s === 1 ? 'angle=PI/4' : `angle=${round((Math.PI / 4) * s)}`,
    halation: { amount: (o.halation ?? 0.5) * s, tint: AMBER },
    weave: { margin: 8 * motion, drift: 2 * motion, jump: 2.5 * motion },
    flicker: { step: round(0.4 * flick), breathe: round(0.15 * flick) },
    fps: o.fps ?? 18,
  };
}

// Old film: monochrome, then dust and scratches, heavy grain, a contrasty toned print curve, a deep vignette.
const PRINT: Curves = {
  r: [
    [0, 0.05],
    [0.2, 0.21],
    [0.5, 0.7],
    [0.85, 0.97],
    [1, 1],
  ],
  g: [
    [0, 0.04],
    [0.2, 0.18],
    [0.5, 0.62],
    [0.85, 0.9],
    [1, 0.95],
  ],
  b: [
    [0, 0.03],
    [0.2, 0.13],
    [0.5, 0.5],
    [0.85, 0.77],
    [1, 0.83],
  ],
};

// Sepia warms the print, mono keeps it silver (every channel on the green curve), cyan swaps red and blue
// for a cyanotype. The halation glow takes the tone's tint.
const TONES: Record<string, { curves: Curves; tint: [number, number, number] }> = {
  sepia: { curves: PRINT, tint: AMBER },
  mono: { curves: { r: PRINT.g, g: PRINT.g, b: PRINT.g }, tint: SILVER },
  cyan: { curves: { r: PRINT.b, g: PRINT.g, b: PRINT.r }, tint: CYAN },
};

function vignetteAngle(depth: number): string | undefined {
  if (depth <= 0) return undefined;

  return depth === 1 ? 'angle=PI/3' : `angle=${round(Math.min(Math.PI / 2, (Math.PI / 3) * depth))}`;
}

function oldFilm(o: RetroLookOptions, s: number): FilmPlan {
  const grain = (o.grain ?? 1) * s;
  const motion = (o.weave ?? 1) * s;
  const flick = (o.flicker ?? 1) * s;
  const tone = TONES[o.tone ?? 'sepia'];

  return {
    head: [
      { type: 'hue', value: `s=${round(1 - s)}` },
      ...scratches(23, Math.round(7 * (o.scratches ?? 1)), 3, s),
      ...dust(29, Math.round(22 * (o.dust ?? 1)), 2, s),
    ],
    grain: [30 * grain],
    seed: 23,
    blur: 0.8,
    curves: curvesAt(tone.curves, s),
    vignette: vignetteAngle((o.vignette ?? 1) * s),
    halation: { amount: (o.halation ?? 0.3) * s, tint: tone.tint },
    weave: { margin: 12 * motion, drift: 2 * motion, jump: 4 * motion },
    flicker: { step: round(0.55 * flick), breathe: round(0.25 * flick) },
    fps: o.fps ?? 16,
  };
}

/** The filters of a retro look; [] at strength 0. */
export function retroLookFilters(
  preset: RetroLookPreset,
  strength = 1,
  options: RetroLookOptions = {},
  ctx?: LookContext
): Filter[] {
  if (strength <= 0) return [];

  if (preset === 'vhs' || preset === 'vhs-tracking') return vhs(preset, options, strength);

  const plan = preset === 'super-8' ? super8(options, strength) : oldFilm(options, strength);

  return film(plan, frameScale(ctx), ctx);
}
