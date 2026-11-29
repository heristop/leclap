import { z } from 'zod';

// The tunable retro looks (vhs, vhs-tracking, super-8, old-film): the `options` of a `{ preset, strength,
// options }` look. Every field is optional and defaults to the bare preset, so `{ "preset": "vhs" }` lowers
// exactly like `"vhs"`. Amounts are multipliers of the preset's own value (1 = as designed, 0 = off), so a
// field reads the same whatever the preset tunes it to. Lowered in editor/presets/retro-looks.ts.

export const RETRO_LOOK_PRESETS = ['vhs', 'vhs-tracking', 'super-8', 'old-film'] as const;

export type RetroLookPreset = (typeof RETRO_LOOK_PRESETS)[number];

/** How often the VHS tracking band rolls through: never, now and then, half the time (vhs-tracking), always. */
export const VHS_TRACKING = ['off', 'rare', 'occasional', 'constant'] as const;

/** The old-film print toning: warm sepia, neutral silver, or a blue-green cyanotype. */
export const FILM_TONES = ['sepia', 'mono', 'cyan'] as const;

/** Camera cadences the film looks step their flicker and gate jumps at. */
export const FILM_CADENCES = [16, 18, 24] as const;

function amount(max: number, what: string): z.ZodOptional<z.ZodNumber> {
  return z.number().min(0).max(max).optional().describe(`${what}, 0..${max} (default 1: as designed; 0 turns it off).`);
}

function halation(fallback: number) {
  return z
    .number()
    .min(0)
    .max(1)
    .optional()
    .describe(
      `Red-orange glow bleeding around the highlights, 0..1 (default ${fallback}). Needs alphamerge; a build without it skips the glow with a warning.`
    );
}

function cadence(fallback: number) {
  return z
    .literal(FILM_CADENCES)
    .optional()
    .describe(
      `Camera cadence in frames per second the flicker and gate jumps step at: 16, 18 or 24 (default ${fallback}).`
    );
}

export const VhsLookOptionsSchema = z
  .object({
    tracking: z
      .enum(VHS_TRACKING)
      .optional()
      .describe(
        'Tracking band: "off", "rare" (one pass in 6 s), "occasional" (half the time) or "constant" (default "off" for vhs, "occasional" for vhs-tracking).'
      ),
    bleed: amount(3, 'Colour smear: the width of the chroma-only blur'),
    noise: amount(3, 'Tape noise: luma streaks and chroma blotches'),
    headSwitch: z.boolean().optional().describe('The torn strip along the bottom lines (default true).'),
  })
  .strict()
  .describe('VHS options (vhs, vhs-tracking).');

export const Super8LookOptionsSchema = z
  .object({
    grain: amount(3, 'Film grain'),
    weave: amount(3, 'Gate weave: the drift and per-frame jump of the picture'),
    flicker: amount(3, 'Exposure flicker'),
    warmth: z
      .number()
      .min(0)
      .max(2)
      .optional()
      .describe('Warm cast of the reversal stock, 0..2 (default 1; 0 = neutral colour, 2 = very golden).'),
    fps: cadence(18),
    halation: halation(0.5),
  })
  .strict()
  .describe('Super 8 options.');

export const OldFilmLookOptionsSchema = z
  .object({
    tone: z.enum(FILM_TONES).optional().describe('Print toning: "sepia" (default), "mono" or "cyan" (cyanotype).'),
    grain: amount(3, 'Film grain'),
    scratches: amount(3, 'Scratch density: light lines and the long dark line'),
    dust: amount(3, 'Dust density: specks and hairs'),
    vignette: z.number().min(0).max(2).optional().describe('Vignette depth, 0..2 (default 1; 0 = none).'),
    weave: amount(3, 'Gate weave: the drift and per-frame jump of the picture'),
    flicker: amount(3, 'Exposure flicker'),
    fps: cadence(16),
    halation: halation(0.3),
  })
  .strict()
  .describe('Old film options.');

export type VhsLookOptions = z.infer<typeof VhsLookOptionsSchema>;
export type Super8LookOptions = z.infer<typeof Super8LookOptionsSchema>;
export type OldFilmLookOptions = z.infer<typeof OldFilmLookOptionsSchema>;
export type RetroLookOptions = VhsLookOptions & Super8LookOptions & OldFilmLookOptions;

/** The options schema of each tunable look (the builder derives its controls from these). */
export const RETRO_LOOK_OPTIONS: Record<RetroLookPreset, z.ZodObject> = {
  vhs: VhsLookOptionsSchema,
  'vhs-tracking': VhsLookOptionsSchema,
  'super-8': Super8LookOptionsSchema,
  'old-film': OldFilmLookOptionsSchema,
};

export const RetroStrengthSchema = z
  .number()
  .min(0)
  .max(1)
  .describe(
    'How much of the look to apply, 0..1 (default 1): every component (grade, grain, marks, weave, flicker) scales toward the untouched footage.'
  );

const FILM_DEFAULTS = { grain: 1, weave: 1, flicker: 1 } as const;

/** Every option at the value the bare preset lowers with (the builder's reset targets). */
export const RETRO_LOOK_DEFAULTS: Record<RetroLookPreset, Record<string, string | number | boolean>> = {
  vhs: { tracking: 'off', bleed: 1, noise: 1, headSwitch: true },
  'vhs-tracking': { tracking: 'occasional', bleed: 1, noise: 1, headSwitch: true },
  'super-8': { ...FILM_DEFAULTS, warmth: 1, fps: 18, halation: 0.5 },
  'old-film': { ...FILM_DEFAULTS, tone: 'sepia', scratches: 1, dust: 1, vignette: 1, fps: 16, halation: 0.3 },
};
