import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { EasingSpecSchema, MotionRoleSchema } from './motion.schemas';
import { ElementIdSchema, timeValue } from './time.schemas';
import { FX_PRIMITIVES, type FxEffectName } from './fx-primitives.schemas';
import { ELEMENT_WHEN } from './repeat.schemas';

// The prose of these schemas lives in fx-target.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

export {
  FX_PRIMITIVES,
  type FxDefaults,
  type FxDoc,
  type FxEffectName,
  type FxIntent,
  type FxPrimitive,
} from './fx-primitives.schemas';

// ── fx targets (editor/presets/fx-target.ts) ─────────────────────────────────────
//
// Procedural effects live INSIDE the element they decorate: a target names that element, the effect
// derives its geometry from it (so one descriptor adapts to landscape, portrait and square) and its light
// is clipped to the target's shape. Targets resolve at compile time to an even-pixel rectangle.

const FRACTION = /^(iw|ih)\s*\*\s*(\d*\.?\d+)$/;

const DimensionSchema = z.union([
  z.number(),
  z.string().regex(FRACTION, 'a number of px, or a fraction of the frame: "iw*0.5" (width) / "ih*0.25" (height)'),
]);

export const FxRectTargetSchema = z
  .object({
    // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
    x: DimensionSchema.clone(),
    y: DimensionSchema.clone(),
    w: DimensionSchema.clone(),
    h: DimensionSchema.clone(),
    radius: z.number().min(0).max(2000).optional(),
  })
  .strict();

export const FxPaneRectTargetSchema = z
  .object({
    pane: z.union([z.literal(0), z.literal(1)]),
    rect: z.tuple([z.number().min(0), z.number().min(0), z.number().positive(), z.number().positive()]),
    space: z.enum(['source', 'canvas']).optional(),
  })
  .strict();

export const FX_TARGET_REF = /^(pane|layer|text):(\d+)$/;

// Annotated: inferred in place, the union grows every graphic's type past what a declaration file can print.
export const FxTargetSchema: z.ZodType<FxTarget> = z
  .union([
    z.literal('frame'),
    z.string().regex(FX_TARGET_REF, 'use "frame", "pane:<i>", "layer:<i>", "text:<i>" or a {x,y,w,h,radius} rectangle'),
    FxRectTargetSchema,
    FxPaneRectTargetSchema,
  ])
  .meta({ id: 'FxTarget' });

export type FxRectTarget = z.infer<typeof FxRectTargetSchema>;
export type FxPaneRectTarget = z.infer<typeof FxPaneRectTargetSchema>;
/** "frame", "pane:<i>" / "layer:<i>" / "text:<i>", or a rectangle. */
export type FxTarget = string | FxRectTarget | FxPaneRectTarget;

// ── the fx graphic: one primitive (fx-primitives.schemas.ts) plus the fields every primitive shares ──

export const FX_COMMON = {
  id: ElementIdSchema.optional(),
  target: FxTargetSchema.optional(),
  at: timeValue(z.number().min(0)).optional(),
  duration: z.number().min(0.1).max(30).optional(),
  ease: EasingSpecSchema.optional(),
  role: MotionRoleSchema.optional(),
  until: timeValue(z.number().min(0)).optional(),
  repeat: z.number().int().min(1).max(8).optional(),
  every: z.number().min(0.2).max(30).optional(),
  color: ColorToken.optional(),
  intensity: z.number().min(0).max(1).optional(),
  seed: z.number().int().min(0).optional(),
  above: z.boolean().optional(),
};

/** The shared fields' descriptions, for the motion catalog (after describeSchemaDocs()). */
export function fxSharedFields(): Record<string, string> {
  return Object.fromEntries(Object.entries(FX_COMMON).map(([key, schema]) => [key, schema.description ?? '']));
}

function fxObject<N extends FxEffectName>(effect: N) {
  const primitive = FX_PRIMITIVES[effect];

  // Described by describeFxPrimitives (fx-docs.ts): its summary and tuning note, like every field of the row.
  return z
    .object({ type: z.literal('fx'), effect: z.literal(effect), ...FX_COMMON, ...ELEMENT_WHEN, ...primitive.params })
    .strict();
}

type FxObject = ReturnType<typeof fxObject<FxEffectName>>;

export const FX_EFFECT_NAMES = Object.keys(FX_PRIMITIVES) as [FxEffectName, ...FxEffectName[]];

export const FxGraphicSchema = z.discriminatedUnion(
  'effect',
  FX_EFFECT_NAMES.map(fxObject) as unknown as [FxObject, ...FxObject[]]
);

export type FxGraphic = z.infer<typeof FxGraphicSchema>;
// One primitive's own fields (indexing the rows with a generic N in fxObject would merge them all).
type FxParamsOf<N extends FxEffectName> = N extends FxEffectName
  ? (typeof FX_PRIMITIVES)[N]['params'] extends infer P extends z.ZodRawShape
    ? z.infer<z.ZodObject<P>>
    : never
  : never;

/** The fx graphic of one primitive, with its own fields typed. */
export type FxGraphicOf<N extends FxEffectName> = N extends FxEffectName
  ? { type: 'fx'; effect: N } & z.infer<z.ZodObject<typeof FX_COMMON>> & FxParamsOf<N>
  : never;

/**
 * A validated fx graphic as its own primitive's shape. FxGraphic (inferred from variants built off one
 * generic row type) merges every primitive's fields into one object, so a field two primitives type
 * differently (ripple's `radius` is a number, burst's an [inner, outer] pair) cannot be narrowed by `effect`;
 * the schema already checked `g` against the variant its `effect` names.
 */
export function fxGraphicOf(g: FxGraphic): FxGraphicOf<FxEffectName> {
  return g as FxGraphicOf<FxEffectName>;
}
