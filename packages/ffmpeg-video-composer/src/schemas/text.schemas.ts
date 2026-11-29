import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { RevealSchema, TextEffectSchema } from './effects.schemas';
import { TranslationSchema, FontInputSchema } from './global.schemas';
import { MotionRoleSchema } from './motion.schemas';

// The prose of these schemas lives in text.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// Author-facing text sugar — caption, title card and lower third. Each lowers to drawtext/drawbox/fade
// filters via the text presets (editor/presets/captions.ts, text-blocks.ts), so authors describe intent
// (kicker/headline/accent/reveal) instead of hand-writing positioned drawtext + timing expressions.

// ── caption ────────────────────────────────────────────────────────────────────

export const CAPTION_STYLES = ['bar', 'subtle', 'bold'] as const;
export const CAPTION_POSITIONS = ['top', 'center', 'bottom', 'lower-third'] as const;
export const CAPTION_ALIGNS = ['left', 'center', 'right'] as const;

// A styled lower-third / overlay caption. The `style` preset sets the base look; the optional
// fields override it. Consumed by the caption preset (editor/presets/captions.ts), which turns this
// into a single drawtext filter.
export const CaptionSchema = z
  .object({
    // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
    text: TranslationSchema.clone(),
    style: z.enum(CAPTION_STYLES).optional(),
    position: z.enum(CAPTION_POSITIONS).optional(),
    align: z.enum(CAPTION_ALIGNS).optional(),
    font: FontInputSchema.optional(),
    fontsize: z.number().positive().optional(),
    color: ColorToken.optional(),
    box: z.boolean().optional(),
    boxColor: ColorToken.optional(),
    boxOpacity: z.number().min(0).max(1).optional(),
    reveal: RevealSchema.optional(),
    effect: TextEffectSchema.optional(),
    wrap: z.enum(['greedy', 'balanced']).optional(),
    fit: z
      .object({
        minSize: z.number().min(8).max(400).optional(),
        maxLines: z.number().int().min(1).max(4).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type Caption = z.infer<typeof CaptionSchema>;

// ── title card ───────────────────────────────────────────────────────────────────

// A per-line style override for a title card line. Every field is optional so the preset look
// (font / scale-derived size / colour) stays the default; set fields win over it.
export const TitleCardLineStyleSchema = z
  .object({
    font: FontInputSchema.optional(),
    fontsize: z.number().positive().optional(),
    color: ColorToken.optional(),
  })
  .strict();

export type TitleCardLineStyle = z.infer<typeof TitleCardLineStyleSchema>;

// A kicker / headline / subtitle card for color_background sections. Lowered by the titleCard preset
// (editor/presets/text-blocks.ts) into the drawtext/drawbox/fade filters intros and outros used to
// author by hand. Positions and sizes are derived from the output scale so it renders in any orientation.
export const TitleCardSchema = z
  .object({
    kicker: TranslationSchema.optional(),
    headline: TranslationSchema.optional(),
    subtitle: TranslationSchema.optional(),
    kickerStyle: TitleCardLineStyleSchema.optional(),
    headlineStyle: TitleCardLineStyleSchema.optional(),
    subtitleStyle: TitleCardLineStyleSchema.optional(),
    accent: ColorToken.optional(),
    align: z.enum(['left', 'center']).optional(),
    background: ColorToken.optional(),
    reveal: RevealSchema.optional(),
    role: MotionRoleSchema.optional(),
    stagger: z.number().min(0).max(1).optional(),
    effect: TextEffectSchema.optional(),
    fade: z
      .object({
        in: z.boolean().optional(),
        out: z.boolean().optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

// ── counter ────────────────────────────────────────────────────────────────────

/** Locales whose digit grouping and decimal mark the counter knows; anything else formats as "en". */
export const COUNTER_LOCALES = ['en', 'fr', 'de', 'es', 'it', 'pt', 'nl', 'de-CH', 'ja', 'zh', 'ko'] as const;

// The rolling number of a kinetic `counter` block (editor/presets/text-counter.ts). Its timing is the
// block's own (`delay`, `duration`, `ease`); these fields shape the number.
export const CounterSchema = z
  .object({
    from: z.number().min(0).max(1e11),
    to: z.number().min(0).max(1e11).optional(),
    decimals: z.number().int().min(0).max(4).optional(),
    prefix: z.string().max(12).optional(),
    suffix: z.string().max(12).optional(),
    locale: z.enum(COUNTER_LOCALES).optional(),
    grouping: z.boolean().optional(),
    tabular: z.boolean().optional(),
    overshoot: z.number().min(0).max(0.1).optional(),
  })
  .strict();

export type CounterSpec = z.infer<typeof CounterSchema>;

// ── lower third ────────────────────────────────────────────────────────────────

export const LOWER_THIRD_STYLES = ['clean-bar', 'side-rule', 'kicker', 'stack-bars', 'pill'] as const;
export type LowerThirdStyle = (typeof LOWER_THIRD_STYLES)[number];

/** The reveal each lower-third style's lines use when the block sets none (lowering and timeline agree). */
export const LOWER_THIRD_STYLE_REVEALS: Record<LowerThirdStyle, 'fade' | 'rise' | 'slide-right'> = {
  'clean-bar': 'slide-right',
  'side-rule': 'slide-right',
  kicker: 'rise',
  'stack-bars': 'slide-right',
  pill: 'fade',
};

// A title/subtitle band composited over a clip. Lowered by the lowerThird preset
// (editor/presets/text-blocks.ts) into the drawbox/drawtext filters that used to require inputs/maps/@name.
export const LowerThirdSchema = z
  .object({
    title: TranslationSchema.optional(),
    subtitle: TranslationSchema.optional(),
    accent: ColorToken.optional(),
    bandColor: ColorToken.optional(),
    boxOpacity: z.number().min(0).max(1).optional(),
    position: z.enum(['bottom', 'top']).optional(),
    style: z.enum(LOWER_THIRD_STYLES).optional(),
    badge: TranslationSchema.optional(),
    reveal: RevealSchema.optional(),
    role: MotionRoleSchema.optional(),
    effect: TextEffectSchema.optional(),
  })
  .strict();
