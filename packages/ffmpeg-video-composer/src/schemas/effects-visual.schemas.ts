import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { RevealSchema } from './reveal.schemas';
import { FilterExpression } from './filter-expression.schemas';
import {
  OldFilmLookOptionsSchema,
  RETRO_LOOK_PRESETS,
  RetroStrengthSchema,
  Super8LookOptionsSchema,
  VhsLookOptionsSchema,
} from './retro-look.schemas';

// The prose of these schemas lives in effects-visual.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// Section visual effects — the look/grade preset list, colour-grade, motion/geometry and background
// layer/framing schemas — live here to keep `effects.schemas` under the max-lines budget; all are
// re-exported from `./effects.schemas` so importers keep a single entry point.

/** FFmpeg's `curves` presets (vf_curves.c), the only values `preset=` takes. */
export const CURVES_PRESETS = [
  'none',
  'color_negative',
  'cross_process',
  'darker',
  'increase_contrast',
  'lighter',
  'linear_contrast',
  'medium_contrast',
  'negative',
  'strong_contrast',
  'vintage',
] as const;

export const LOOK_PRESETS = [
  'cinematic',
  'warm',
  'cool',
  'vintage',
  'noir',
  'vivid',
  'dreamy',
  // LUT-backed cinema looks (lut3d + a generated .cube) — a stronger grade than the eq/curves presets.
  'teal-orange',
  'warm-film',
  'mono-film',
  'noir-film',
  'vivid-pop',
  'golden-hour',
  'cyberpunk',
  'vaporwave',
  'bleach-bypass',
  'classic-chrome',
  // Stylized looks (Phase 4): duotone/posterize/sketch/glitch/soft-vignette, then retro (vhs/vhs-tracking/super-8/old-film) — see looks.ts LOOK_TABLE.
  'duotone',
  'posterize',
  'sketch',
  'glitch',
  'soft-vignette',
  'vhs',
  'vhs-tracking',
  'super-8',
  'old-film',
] as const;

type LookPreset = (typeof LOOK_PRESETS)[number];

/** The look presets backed by a generated `.cube` (lut3d): the only ones `strength` can blend. */
export const LUT_LOOK_PRESETS = [
  'teal-orange',
  'warm-film',
  'mono-film',
  'noir-film',
  'vivid-pop',
  'golden-hour',
  'cyberpunk',
  'vaporwave',
  'bleach-bypass',
  'classic-chrome',
] as const;

// ── grade / look ───────────────────────────────────────────────────────────────

const LutStrengthSchema = z.number().min(0).max(1);

const RETRO_LOOKS = new Set<string>(RETRO_LOOK_PRESETS);

function retroLook<P extends z.ZodType<string>, O extends z.ZodObject>(preset: P, options: O) {
  return z
    .object({
      // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
      preset: preset.clone(),
      strength: RetroStrengthSchema.optional(),
      options: options.optional(),
    })
    .strict();
}

export const LookSchema = z.union([
  z.enum(LOOK_PRESETS),
  z.discriminatedUnion('preset', [
    z
      .object({
        preset: z.enum(LOOK_PRESETS.filter((name) => !RETRO_LOOKS.has(name)) as [LookPreset, ...LookPreset[]]),
        strength: LutStrengthSchema.optional(),
      })
      .strict(),
    retroLook(z.enum(['vhs', 'vhs-tracking']), VhsLookOptionsSchema),
    retroLook(z.literal('super-8'), Super8LookOptionsSchema),
    retroLook(z.literal('old-film'), OldFilmLookOptionsSchema),
  ]),
]);

export const GradeLutSchema = z
  .object({
    url: z.string().min(1),
    strength: LutStrengthSchema.optional(),
  })
  .strict();

const ChannelAdjustSchema = z.object({
  r: z.number().min(-1).max(1).optional(),
  g: z.number().min(-1).max(1).optional(),
  b: z.number().min(-1).max(1).optional(),
});

export const GradeSchema = z.object({
  brightness: z.number().min(-1).max(1).optional(),
  contrast: z.number().min(0).max(2).optional(),
  saturation: z.number().min(0).max(3).optional(),
  gamma: z.number().min(0.1).max(3).optional(),
  hue: z.number().min(-180).max(180).optional(),
  colorBalance: z
    .object({
      shadows: ChannelAdjustSchema.optional(),
      midtones: ChannelAdjustSchema.optional(),
      highlights: ChannelAdjustSchema.optional(),
    })
    .optional(),
  blur: z.number().min(0).max(20).optional(),
  grain: z.number().min(0).max(1).optional(),
  temperature: z.number().min(-1).max(1).optional(),
  tint: z.number().min(-1).max(1).optional(),
  denoise: z.number().min(0).max(1).optional(),
  sharpen: z.number().min(0).max(1).optional(),
  curvesPreset: z.enum(CURVES_PRESETS).optional(),
  lut: GradeLutSchema.optional(),
});

// ── motion effects ─────────────────────────────────────────────────────────────

export const MotionEffectSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('kenburns'),
    direction: z.enum(['in', 'out', 'left', 'right', 'up', 'down']).optional(),
    intensity: z.number().min(1.01).max(2).optional(),
  }),
  z.object({
    type: z.literal('rotate'),
    angle: z.number(),
  }),
  z.object({
    type: z.literal('crop'),
    w: FilterExpression.clone(),
    h: FilterExpression.clone(),
    x: FilterExpression.optional(),
    y: FilterExpression.optional(),
  }),
  z.object({
    type: z.literal('flip'),
    axis: z.enum(['horizontal', 'vertical']),
  }),
  z.object({
    type: z.literal('shake'),
    intensity: z.number().min(1).max(20).optional(),
    frequency: z.number().min(0.5).max(8).optional(),
  }),
  z.object({
    type: z.literal('pulse'),
    intensity: z.number().min(1.01).max(1.3).optional(),
    frequency: z.number().min(0.25).max(4).optional(),
  }),
]);

// ── background layer ───────────────────────────────────────────────────────────

export const BackgroundLayerSchema = z.object({
  color: ColorToken.optional(),
  opacity: z.number().min(0).max(1).optional(),
  x: FilterExpression.optional(),
  y: FilterExpression.optional(),
  w: FilterExpression.optional(),
  h: FilterExpression.optional(),
  gradient: z
    .object({
      from: ColorToken.clone(),
      to: ColorToken.clone(),
      direction: z.enum(['horizontal', 'vertical', 'diagonal']).optional(),
      angle: z.number().optional(),
      shape: z.enum(['linear', 'radial', 'circular', 'spiral']).optional(),
    })
    .optional(),
  border: z
    .object({
      color: ColorToken.clone(),
      width: z.number().int().min(1),
    })
    .optional(),
  reveal: RevealSchema.optional(),
});

// ── framing guide ──────────────────────────────────────────────────────────────

export const FramingGuideSchema = z.object({
  type: z.literal('silhouette'),
  position: z.enum(['left', 'center', 'right']),
  opacity: z.number().min(0).max(1).optional(),
  style: z.enum(['bust', 'outline']).optional(),
});
