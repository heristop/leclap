// Wires an HTML layer input into the asset stage (AssetManager.fetchAssets): the stage context from the
// build's collaborators, the staged `html:<hash>` url written back on the input, and the PNG (drawn at 2×)
// scaled to the layer's box unless the author set a scale. HTML caption tracks stage through the same context.

import type AbstractFilesystem from '../../platform/filesystem/AbstractFilesystem';
import type AbstractLogger from '../../platform/logging/AbstractLogger';
import type Segment from '../../core/models/Segment';
import type { FontRequest } from '../../core/models/Segment';
import type { MapAnimationInput } from '@/core/types';
import { htmlLayerDensity } from '@/core/html/limits';
import { defaultHtmlFamily } from '@/core/html/html-fonts';
import { templateFontSpecs, type TemplateFontFace } from '@/core/html/template-fonts';
import { loadTemplateFonts } from '@/core/html/template-font-load';
import type { CaptionTrack } from '@/core/captions/caption-html';
import {
  registeredHtmlRasteriser,
  stageHtmlLayer,
  type HtmlLayerInput,
  type HtmlStageContext,
} from './stage-html-layer';
import { stageCaptionTrack } from './stage-caption-track';

export interface HtmlAssetDeps {
  filesystem: AbstractFilesystem;
  logger: AbstractLogger;
  segment: Pick<Segment, 'panelsDir' | 'fontsDir' | 'currentSection'>;
  global: unknown;
  valueOf: (name: string) => string | undefined;
  stageFont: (request: FontRequest) => Promise<void>;
  /** The template's staged-media cache (url → path). */
  cache: Record<string, string>;
  /** The template's output fps (global.fps), the rate an animated card is drawn at; default DefaultConfig.FPS. */
  fps?: number;
}

export type HtmlInputItem = MapAnimationInput & HtmlLayerInput;

// The template's own fonts are read once per render (its global), however many layers use them, and a
// failed read fails every layer the same way.
const TEMPLATE_FONTS = new WeakMap<object, Promise<TemplateFontFace[]>>();

export function templateFonts(deps: Pick<HtmlAssetDeps, 'global' | 'filesystem'>): Promise<TemplateFontFace[]> {
  const specs = templateFontSpecs(deps.global);

  if (specs.length === 0 || deps.global === null || typeof deps.global !== 'object') return Promise.resolve([]);

  const loaded =
    TEMPLATE_FONTS.get(deps.global) ?? loadTemplateFonts(specs, (src) => deps.filesystem.readTemplateFont(src));

  TEMPLATE_FONTS.set(deps.global, loaded);

  return loaded;
}

// The PNG is drawn at 2×: scaled back to the box unless the author chose a scale. Authored inputs may
// omit options altogether (the schema has them optional).
function withBoxScale(
  options: Partial<MapAnimationInput['options']> | undefined,
  item: HtmlLayerInput
): MapAnimationInput['options'] {
  const scale = options?.scale ?? `${item.width ?? 0}:${item.height ?? 0}`;

  return { ...options, scale } as MapAnimationInput['options'];
}

// The stage context of an HTML layer from the build's collaborators.
async function stageContext(deps: HtmlAssetDeps): Promise<HtmlStageContext> {
  const { filesystem, segment } = deps;

  return {
    filesystem,
    logger: deps.logger,
    dir: segment.panelsDir,
    section: segment.currentSection?.name ?? '',
    lookup: deps.valueOf,
    defaultFamily: defaultHtmlFamily(deps.global),
    loadFont: async (file) => {
      await deps.stageFont({ file });

      return filesystem.readFile(`${segment.fontsDir}/${file}`);
    },
    templateFonts: await templateFonts(deps),
    rasteriser: registeredHtmlRasteriser(),
    fps: deps.fps,
  };
}

// How many times larger than its authored box the layer is shown: the width of `options.scale` over `width`
// (the director grows the scale with the frame, 3x at 4k), or undefined for an expression we cannot read.
function shownFactor(item: HtmlLayerInput & { options?: Partial<MapAnimationInput['options']> }): number | undefined {
  const shown = Number.parseFloat((item.options?.scale ?? '').split(':')[0]);

  return shown > 0 && item.width ? shown / item.width : undefined;
}

export async function stageHtmlInput(item: HtmlInputItem, deps: HtmlAssetDeps): Promise<void> {
  const context = { ...(await stageContext(deps)), density: htmlLayerDensity(shownFactor(item)) };
  const staged = await stageHtmlLayer(item, context);

  item.url = staged.url;
  item.options = withBoxScale(item.options, item);
  // Layer tracks run on the card's own frames: its last one is held for them past the motion span.
  if (staged.frames !== undefined && item.options.animate) item.holdFrame = staged.frames - 1;
  deps.cache[staged.url] = staged.path;
}

/** Stages a section's HTML caption track (subtitles.renderer "html"); returns its `-i` fragment. */
export async function stageCaptionInput(track: CaptionTrack, deps: HtmlAssetDeps): Promise<string> {
  return (await stageCaptionTrack(track, await stageContext(deps))).arg;
}
