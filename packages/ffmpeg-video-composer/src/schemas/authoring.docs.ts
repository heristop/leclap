// The schemas (or shared field shapes) the docs modules describe, by name, and their prose keyed by that name
// then a path inside it (schema-doc-paths.ts). Adding prose for a schema: an entry in its docs module, and
// the schema here when it is new.
import { CONFIG_DOCS } from './config.docs';
import { VISUAL_DOCS } from './effects-visual.docs';
import {
  BackgroundLayerSchema,
  FramingGuideSchema,
  GradeLutSchema,
  GradeSchema,
  LookSchema,
  MotionEffectSchema,
} from './effects-visual.schemas';
import { FieldSpecSchema, FieldsSchema } from './fields.schemas';
import { FX_TARGET_DOCS } from './fx-target.docs';
import { FX_COMMON, FxGraphicSchema, FxPaneRectTargetSchema, FxRectTargetSchema, FxTargetSchema } from './fx.schemas';
import { GRAPHICS_DOCS } from './graphics.docs';
import { STROKE_DOCS } from './graphics-stroke.docs';
import { cornerStrokeFields, frameStrokeFields, underlineStrokeFields } from './graphics-stroke.schemas';
import { GRAPHIC_PLACEMENT, GRAPHIC_TIMING, GraphicSchema, GraphicsSchema } from './graphics.schemas';
import { LAYOUT_DOCS } from './layout.docs';
import { BeforeAfterLayoutSchema, SectionLayoutSchema, SplitLayoutSchema } from './layout.schemas';
import { PARTIAL_DOCS } from './partial.docs';
import {
  PARTIAL_REF_TIMING_FIELDS,
  PARTIAL_REF_VARIABLE_FIELDS,
  PartialAlignSchema,
  PartialEnvelopeSchema,
  SyncPointSchema,
  TemplatePartialSchema,
} from './partial.schemas';
import { CoverSchema } from './global.schemas';
import { PosterFooterSchema, PosterSchema } from './poster.schemas';
import type { DocRoot } from './schema-doc-paths';
import { ScopeSchema, ScopesSchema } from './scopes.schemas';
import { TemplateFontSchema, TemplateFontsSchema } from './template-fonts.schemas';
import { TEXT_DOCS } from './text.docs';
import {
  CaptionSchema,
  CounterSchema,
  LowerThirdSchema,
  TitleCardLineStyleSchema,
  TitleCardSchema,
} from './text.schemas';

export const AUTHORING_ROOTS = {
  CoverSchema,
  PosterFooterSchema,
  PosterSchema,
  ScopeSchema,
  ScopesSchema,
  TemplateFontSchema,
  TemplateFontsSchema,
  FieldSpecSchema,
  FieldsSchema,
  FX_COMMON,
  FxGraphicSchema,
  FxPaneRectTargetSchema,
  FxRectTargetSchema,
  FxTargetSchema,
  cornerStrokeFields,
  frameStrokeFields,
  underlineStrokeFields,
  GRAPHIC_PLACEMENT,
  GRAPHIC_TIMING,
  GraphicSchema,
  GraphicsSchema,
  BackgroundLayerSchema,
  FramingGuideSchema,
  GradeLutSchema,
  GradeSchema,
  LookSchema,
  MotionEffectSchema,
  CaptionSchema,
  CounterSchema,
  LowerThirdSchema,
  TitleCardLineStyleSchema,
  TitleCardSchema,
  PARTIAL_REF_TIMING_FIELDS,
  PARTIAL_REF_VARIABLE_FIELDS,
  PartialAlignSchema,
  PartialEnvelopeSchema,
  SyncPointSchema,
  TemplatePartialSchema,
  BeforeAfterLayoutSchema,
  SectionLayoutSchema,
  SplitLayoutSchema,
} satisfies Record<string, DocRoot>;

export type AuthoringRootName = keyof typeof AUTHORING_ROOTS;

export const AUTHORING_DOCS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...CONFIG_DOCS,
  ...FX_TARGET_DOCS,
  ...STROKE_DOCS,
  ...GRAPHICS_DOCS,
  ...VISUAL_DOCS,
  ...TEXT_DOCS,
  ...PARTIAL_DOCS,
  ...LAYOUT_DOCS,
};
