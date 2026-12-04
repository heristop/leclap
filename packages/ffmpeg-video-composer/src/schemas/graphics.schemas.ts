import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { EasingSpecSchema, MotionRoleSchema } from './motion.schemas';
import { ElementIdSchema, timeValue } from './time.schemas';
import { TranslationSchema } from './global.schemas';
import { FxGraphicSchema } from './fx.schemas';
import {
  cornerStrokeFields,
  frameStrokeFields,
  paneInsetIssue,
  underlineStrokeFields,
} from './graphics-stroke.schemas';
import { pathGeometryError, pathStrokeFields } from './graphics-path.schemas';
import { shapeFields, shapeGraphicError } from './graphics-shape.schemas';
import { ELEMENT_WHEN } from './repeat.schemas';

// ── animated graphics (docs/plans/motion-system.md §4.4) ──────────────────────
//
// Editorial shapes and light hits that animate in on a curve: flash, bars, underline, frame, corners,
// wipe, panel; pixel effects (glitch, focus) and data / broadcast graphics (progress, ticker,
// bars-chart). FFmpeg evaluates drawbox geometry once per filter, so each animated frame is its own box
// behind an `enable` window: frame-exact, deterministic, and on every backend.

export const GRAPHIC_TIMING = {
  id: ElementIdSchema.optional(),
  at: timeValue(z.number().min(0)).optional(),
  duration: z.number().positive().max(3).optional(),
  ease: EasingSpecSchema.optional(),
  role: MotionRoleSchema.optional(),
  until: timeValue(z.number().min(0)).optional(),
  color: ColorToken.optional(),
  above: z.boolean().optional(),
};

export const GRAPHIC_PLACEMENT = {
  x: z.number().optional(),
  y: z.number().optional(),
  width: z.number().positive().optional(),
};

const GraphicUnionSchema = z
  .discriminatedUnion('type', [
    z
      .object({
        type: z.literal('flash'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        intensity: z.number().min(0).max(1).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('bars'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        aspect: z.number().min(1).max(4).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('underline'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        ...GRAPHIC_PLACEMENT,
        thickness: z.number().positive().max(80).optional(),
        origin: z.enum(['left', 'center', 'right']).optional(),
        ...underlineStrokeFields,
      })
      .strict(),
    z
      .object({
        type: z.literal('frame'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        inset: z.number().min(0).optional(),
        thickness: z.number().positive().max(40).optional(),
        ...frameStrokeFields,
      })
      .strict()
      .superRefine((g, ctx) => {
        const message = paneInsetIssue(g);

        if (message) ctx.addIssue({ code: 'custom', message, path: ['paneInset'] });
      }),
    z
      .object({
        type: z.literal('corners'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        inset: z.number().min(0).optional(),
        length: z.number().positive().optional(),
        thickness: z.number().positive().max(40).optional(),
        ...cornerStrokeFields,
      })
      .strict()
      .superRefine((g, ctx) => {
        const message = paneInsetIssue(g);

        if (message) ctx.addIssue({ code: 'custom', message, path: ['paneInset'] });
      }),
    z
      .object({
        type: z.literal('path'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        duration: z.number().positive().max(10).optional(),
        ...pathStrokeFields,
      })
      .strict()
      .superRefine((g, ctx) => {
        const message = pathGeometryError(g);

        if (message) ctx.addIssue({ code: 'custom', message, path: g.d === undefined ? [] : ['d'] });
      }),
    z
      .object({
        type: z.literal('shape'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        ...shapeFields,
      })
      .strict()
      .superRefine((g, ctx) => {
        const issue = shapeGraphicError(g);

        if (issue) ctx.addIssue({ code: 'custom', message: issue.message, path: issue.path });
      }),
    z
      .object({
        type: z.literal('wipe'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        direction: z.enum(['left', 'right', 'up', 'down']).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('panel'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        ...GRAPHIC_PLACEMENT,
        height: z.number().positive().optional(),
        from: z.enum(['left', 'right', 'top', 'bottom']).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('glitch'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        intensity: z.number().min(0).max(1).optional(),
        tear: z.number().int().min(2).max(24).optional(),
        hold: z.number().int().min(1).max(6).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('focus'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        direction: z.enum(['in', 'out']).optional(),
        amount: z.number().min(1).max(80).optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('progress'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        duration: z.number().positive().max(600).optional(),
        position: z.enum(['top', 'bottom']).optional(),
        thickness: z.number().positive().max(80).optional(),
        track: ColorToken.optional(),
        ...GRAPHIC_PLACEMENT,
        width: z.number().positive().optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('ticker'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        text: TranslationSchema.describe('The scrolling copy, per locale. {{ variables }} resolve first.'),
        speed: z.number().positive().max(2000).optional(),
        position: z.enum(['top', 'bottom']).optional(),
        height: z.number().positive().max(400).optional(),
        font: z.string().optional(),
        size: z.number().positive().max(300).optional(),
        textColor: ColorToken.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('bars-chart'),
        ...GRAPHIC_TIMING,
        ...ELEMENT_WHEN,
        values: z.array(z.number().min(0)).min(1).max(12),
        labels: z.array(z.string().max(24)).max(12).optional(),
        max: z.number().positive().optional(),
        ...GRAPHIC_PLACEMENT,
        height: z.number().positive().optional(),
        stagger: z.number().min(0).max(1).optional(),
        gap: z.number().min(0).max(0.9).optional(),
        showValues: z.boolean().optional(),
        decimals: z.number().int().min(0).max(4).optional(),
        prefix: z.string().max(12).optional(),
        suffix: z.string().max(12).optional(),
        font: z.string().optional(),
        textColor: ColorToken.optional(),
      })
      .strict(),
    z
      .object({
        type: z.literal('impact'),
        ...ELEMENT_WHEN,
        id: ElementIdSchema.optional(),
        at: timeValue(z.number().min(0)).optional(),
        until: timeValue(z.number().min(0)).optional(),
        repeat: z.number().int().min(1).max(8).optional(),
        every: z.number().min(0.5).max(30).optional(),
        intensity: z.number().min(0).max(1).optional(),
        seed: z.number().int().min(0).optional(),
        role: MotionRoleSchema.optional(),
        above: z.boolean().optional(),
      })
      .strict(),
    FxGraphicSchema,
  ])
  .meta({ id: 'Graphic' });

type GraphicUnionSchemaType = typeof GraphicUnionSchema;

/**
 * The graphic union under a name: declaration emit then references it instead of inlining it into every
 * section and template type, which would exceed the length the compiler serializes (TS7056).
 */
export interface GraphicSchemaType extends GraphicUnionSchemaType {}

export const GraphicSchema: GraphicSchemaType = GraphicUnionSchema;

export const GraphicsSchema = z.array(GraphicSchema).max(24);

export type Graphic = z.infer<typeof GraphicSchema>;
