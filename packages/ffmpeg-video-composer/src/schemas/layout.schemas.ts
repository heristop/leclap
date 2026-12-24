import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { EasingSpecSchema } from './motion.schemas';
import { FontInputSchema } from './global.schemas';
import { REDACT_MAX_RECTS, RedactBlockSchema } from './redact.schemas';
import { followTuning, WalkthroughLayoutSchema } from './layout-walkthrough.schemas';
import { PaneCursorSchema } from './layout-cursor.schemas';

// The prose of these schemas lives in layout.docs.ts and layout-comparison.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// Section layouts: several media in one frame. A split screen tiles panes side by side or stacked; a
// before/after shows one picture and wipes the other in. Both lower to crop/pad/overlay with per-frame
// expressions (no masks), so they render on every backend including the on-device engine.

export const LAYOUT_SECTION_TYPES = ['color_background', 'image_background', 'video', 'project_video'] as const;

const LayoutSourceSchema = z.string().min(1);

const DividerSchema = z
  .object({
    color: ColorToken.optional(),
    width: z.number().positive().max(100).optional(),
  })
  .strict();

export const SplitLayoutSchema = z
  .object({
    type: z.literal('split'),
    sources: z.array(LayoutSourceSchema).min(2).max(4),
    direction: z.enum(['horizontal', 'vertical']).optional(),
    ratio: z.number().min(0.1).max(0.9).optional(),
    gap: z.number().min(0).max(400).optional(),
    divider: DividerSchema.optional(),
  })
  .strict();

export const BeforeAfterLayoutSchema = z
  .object({
    type: z.literal('before-after'),
    // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
    before: LayoutSourceSchema.clone(),
    after: LayoutSourceSchema.clone(),
    wipe: z
      .object({
        at: z.number().min(0).max(600),
        duration: z.number().positive().max(30).optional(),
        direction: z.enum(['right', 'left', 'down', 'up']).optional(),
        ease: EasingSpecSchema.optional(),
      })
      .strict(),
    divider: DividerSchema.optional(),
  })
  .strict();

const RectSchema = z.tuple([z.number().min(0), z.number().min(0), z.number().positive(), z.number().positive()]);

const PaneRectsTuple = z.tuple([RectSchema, RectSchema]).meta({ id: 'ComparisonPaneRects' });
const PaneRectsSchema = PaneRectsTuple.optional();

const SpaceSchema = z.enum(['source', 'canvas']).optional();

// The same rect as RedactRectSchema (redact.schemas.ts) without its own prose: a comparison key gets its prose from
// layout-comparison.docs.ts, one entry per schema.
const PaneRedactRectSchema = z
  .object({
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    w: z.number().int().min(1),
    h: z.number().int().min(1),
  })
  .strict();

// The region of the capture a pane shows, in capture pixels: a schema of its own, for its own prose.
const PaneCropSchema = z
  .object({
    x: z.number().min(0),
    y: z.number().min(0),
    w: z.number().min(2),
    h: z.number().min(2),
  })
  .strict();

const ComparisonPaneSchema = z
  .object({
    source: LayoutSourceSchema,
    trim: z
      .object({ from: z.number().min(0) })
      .strict()
      .optional(),
    fit: z.enum(['contain', 'cover']).optional(),
    radius: z.number().min(0).max(64).optional(),
    size: z.tuple([z.number().positive(), z.number().positive()]).optional(),
    label: z.string().optional(),
    chip: z.string().optional(),
    accent: ColorToken.optional(),
    redact: z.array(PaneRedactRectSchema).max(REDACT_MAX_RECTS).optional(),
    crop: PaneCropSchema.optional(),
    cursor: PaneCursorSchema.optional(),
  })
  .strict();

const ComparisonGeometryBase = {
  padding: z.number().min(0).max(400).optional(),
  gap: z.number().min(0).max(400).optional(),
  top: z.number().min(0).max(1000).optional(),
  bottom: z.number().min(0).max(1000).optional(),
  labelHeight: z.number().min(0).max(400).optional(),
  pane: z.union([z.tuple([z.number().positive(), z.number().positive()]), z.literal('fit')]).optional(),
  columns: z.enum(['outer', 'right']).optional(),
  letterbox: ColorToken.optional(),
  border: z.number().min(0).max(8).optional(),
  borderColor: ColorToken.optional(),
};

const ComparisonGeometryOverrideSchema = z.object(ComparisonGeometryBase).strict();

const ComparisonGeometrySchema = z
  .object({
    ...ComparisonGeometryBase,
    arrange: z.enum(['row', 'stack']).optional(),
    portrait: ComparisonGeometryOverrideSchema.optional(),
    landscape: ComparisonGeometryOverrideSchema.optional(),
  })
  .strict();

// A slow-motion playback speed: above 0, at most 4, never 1 (normal speed). A union, not a refine, so the JSON
// Schema says it too; shared by the evidence block of leclap.config.json.
export const SlowmoFactorSchema = z.union([z.number().gt(0).lt(1), z.number().gt(1).max(4)], {
  error: 'between 0 and 4, not 1 (normal speed)',
});

// The look and timing of a comparison wipe (`reveal: "wipe"`); read only on a wipe. The divider is an object of its
// own (not DividerSchema): its prose is the comparison's.
export const WIPE_FROM = ['right', 'left', 'top', 'bottom'] as const;
export const WIPE_EASES = ['in-out', 'out', 'linear'] as const;

const ComparisonWipeSchema = z
  .object({
    from: z.enum(WIPE_FROM).optional(),
    duration: z.number().gt(0).max(10).optional(),
    ease: z.enum(WIPE_EASES).optional(),
    divider: z
      .union([
        z.literal(false),
        z
          .object({
            color: ColorToken.optional(),
            width: z.number().gt(0).max(16).optional(),
          })
          .strict(),
      ])
      .optional(),
    shadow: z.boolean().optional(),
    handle: z.boolean().optional(),
  })
  .strict();

export const ComparisonLayoutSchema = z
  .object({
    type: z.literal('comparison'),
    panes: z.array(ComparisonPaneSchema).length(2),
    orientation: z.enum(['auto', 'landscape', 'portrait']).optional(),
    reveal: z.enum(['side-by-side', 'wipe']).optional(),
    wipe: ComparisonWipeSchema.optional(),
    duration: z.number().gt(0).max(60),
    still: z.number().min(0).max(600).optional(),
    hold: z
      .object({
        at: z.number().min(0),
        for: z.number().gt(0).max(10),
      })
      .strict()
      .optional(),
    focus: z
      .object({
        rect: RectSchema.optional(),
        rects: PaneRectsSchema,
        space: SpaceSchema,
        at: z.number().min(0).optional(),
        until: z.number().min(0).optional(),
        ramp: z.number().min(0).optional(),
        scale: z.number().min(1).max(4).optional(),
        mode: z.enum(['focus', 'overview-then-focus']).optional(),
        delay: z.number().min(0).max(10).optional(),
        padding: z.number().min(0).max(400).optional(),
        frame: z.enum(['capture', 'pane']).optional(),
        follow: z.enum(['region', 'cursor', 'before', 'after']).optional(),
        ...followTuning(),
      })
      .strict()
      .optional(),
    slowmo: z
      .object({
        at: z.number().min(0),
        span: z.number().gt(0),
        factor: SlowmoFactorSchema.clone(),
      })
      .strict()
      .optional(),
    spotlight: z
      .object({
        rect: RectSchema.optional(),
        rects: PaneRectsSchema,
        space: SpaceSchema,
        dim: z.number().gt(0).lt(1).optional(),
        color: ColorToken.optional(),
        follow: z.boolean().optional(),
      })
      .strict()
      .optional(),
    outline: z
      .object({
        rects: PaneRectsTuple,
        colors: z.tuple([ColorToken, ColorToken]).optional(),
        thickness: z.number().min(1).max(32).optional(),
      })
      .strict()
      .optional(),
    geometry: ComparisonGeometrySchema.optional(),
    redactBlock: RedactBlockSchema.optional(),
    labels: z
      .object({
        font: FontInputSchema.optional(),
        size: z.number().min(8).max(200).optional(),
        chipSize: z.number().min(8).max(200).optional(),
        color: ColorToken.optional(),
        chipColor: ColorToken.optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const SectionLayoutSchema = z
  .discriminatedUnion('type', [
    SplitLayoutSchema,
    BeforeAfterLayoutSchema,
    ComparisonLayoutSchema,
    WalkthroughLayoutSchema,
  ])
  .meta({ id: 'SectionLayout' });

export type SectionLayout = z.infer<typeof SectionLayoutSchema>;
export type SplitLayout = z.infer<typeof SplitLayoutSchema>;
export type BeforeAfterLayout = z.infer<typeof BeforeAfterLayoutSchema>;
export type ComparisonLayout = z.infer<typeof ComparisonLayoutSchema>;
export { WalkthroughLayoutSchema, type WalkthroughLayout } from './layout-walkthrough.schemas';
