// Browser entry point - excludes Node.js-specific code
import 'reflect-metadata';
import { setResolutionPlatform } from './core/resolution';
import type { FFmpegCoreLoader } from './platform/ffmpeg/FFmpegWasmAdapter';
import type { ProjectConfig, TemplateDescriptor } from './core/types';
import type { HtmlWasmLoader } from './core/html/html-engine';
import type { PosterDescriptorOptions } from './core/poster/poster-plan';
import type { BrowserPosterOptions, BrowserPosterResult } from './platform/poster/poster-browser';
import type { HtmlLayerPreview, HtmlLayerPreviewRequest } from './services/html-raster/html-layer-preview';
import type { TemplateFontFace, TemplateFontSpec } from './core/html/template-fonts';
import type { TemplateFontReader } from './core/html/template-font-load';
import type {
  EffectRenderer,
  ResolveTemplateEffectsOptions,
  ResolvedTemplateEffects,
} from './core/resolve-template-effects';

// WASM keeps every input and intermediate in MEMFS (about 2 GB): 4k is refused here (docs/engine-configuration.md).
setResolutionPlatform('browser');

export interface BrowserCompileOptions {
  /**
   * Loads the ffmpeg.wasm core, for a host that serves it itself; the pinned version from unpkg when
   * omitted. Read once, on the compile that initializes the platform.
   */
  loadFFmpegCore?: FFmpegCoreLoader;
  /**
   * Loads the HTML layer rasteriser's WebAssembly (resvg.wasm, hb-subset.wasm, hb.wasm), which the host serves
   * itself; the engine fetches none from a third party. Without it, a template with an HTML layer fails
   * validation with html_unavailable.
   */
  loadHtmlWasm?: HtmlWasmLoader;
}

// The render graph (director, editor, managers) and the template validator live in lazily loaded chunks:
// importing the entry for its models, schemas or catalogs never pays for them.
export async function compileBrowser(
  projectConfig: ProjectConfig,
  templateDescriptor: TemplateDescriptor,
  onProgress?: (progress: number) => void,
  options: BrowserCompileOptions = {}
): Promise<string | null> {
  try {
    const { runBrowserCompilation } = await import('./browser-compile');

    return await runBrowserCompilation(projectConfig, templateDescriptor, onProgress, options);
  } catch (error) {
    throw new Error(`Browser video compilation failed: ${error instanceof Error ? error.message : 'Unknown error'}`);
  }
}

/**
 * Draws one HTML layer as a render would (the builder's live preview); the rasteriser loads on first use, from
 * `options.loadHtmlWasm` (required: without it the preview rejects).
 */
export async function renderHtmlLayerPreview(
  request: HtmlLayerPreviewRequest,
  options: Pick<BrowserCompileOptions, 'loadHtmlWasm'> = {}
): Promise<HtmlLayerPreview> {
  const { previewHtmlLayerInBrowser } = await import('./platform/html/html-rasteriser-browser');

  return previewHtmlLayerInBrowser(request, options.loadHtmlWasm);
}

/**
 * The WebP poster of the video `compile` returned (`outputPath`), through the adapters that compile registered:
 * the same moment and FFmpeg arguments as `leclap render --poster`. The poster code loads on first use.
 * `descriptor` is the expanded, format-resolved template. A footer needs `options.loadHtmlWasm`; without it,
 * or when a font cannot be read, the poster is written without the footer, with a warning. Pass `sizeBytes` (the
 * video's size) so the engine does not read the whole video back to measure it.
 *
 * Failures are PosterError, which is deliberately not a static export (it would pull the poster code into the eager
 * graph): match on `error.name === 'PosterError'` and `error.code` (the `PosterErrorCode` type is exported).
 */
export async function renderPosterBrowser(
  outputPath: string,
  descriptor: TemplateDescriptor,
  options: BrowserPosterOptions
): Promise<BrowserPosterResult> {
  const { renderPosterInBrowser } = await import('./platform/poster/poster-browser');

  return renderPosterInBrowser(outputPath, descriptor, options);
}

export type { BrowserPosterOptions, BrowserPosterResult } from './platform/poster/poster-browser';
export type { PosterErrorCode, PosterDescriptorOptions } from './core/poster/poster-plan';

/**
 * The template as the render drew it (fields expanded, format resolved): what `renderPosterBrowser` takes, and the
 * same descriptor `posterDescriptor` builds on the Node entry. Loaded on first use, like the poster itself.
 */
export async function posterDescriptorBrowser(
  descriptor: TemplateDescriptor,
  options?: PosterDescriptorOptions
): Promise<TemplateDescriptor> {
  const { posterDescriptor } = await import('./core/poster/poster-plan');

  return posterDescriptor(descriptor, options);
}
export type { HtmlLayerPreview, HtmlLayerPreviewRequest, HtmlWasmLoader };
export type { HtmlLayerFinding } from './services/html-raster/html-layer-findings';
export {
  templateFontSpecs,
  TemplateFontError,
  TEMPLATE_FONT_MAX_BYTES,
  type TemplateFontFace,
  type TemplateFontSpec,
} from './core/html/template-fonts';

/** A template's `global.fonts` loaded for renderHtmlLayerPreview; the loader is fetched on first use. */
export async function loadTemplateFonts(
  specs: readonly TemplateFontSpec[],
  read: TemplateFontReader
): Promise<TemplateFontFace[]> {
  const { loadTemplateFonts: load } = await import('./core/html/template-font-load');

  return load(specs, read);
}

export {
  default as FFmpegWasmAdapter,
  FFMPEG_CORE_VERSION,
  type FFmpegCoreLoader,
  type FFmpegCoreTarget,
} from './platform/ffmpeg/FFmpegWasmAdapter';
export { default as BrowserFilesystemAdapter } from './platform/filesystem/BrowserFilesystemAdapter';
export { default as AbstractFFmpeg } from './platform/ffmpeg/AbstractFFmpeg';
export { default as AbstractFilesystem } from './platform/filesystem/AbstractFilesystem';
export { default as AbstractLogger } from './platform/logging/AbstractLogger';
export { default as Template } from './core/models/template-model';

/**
 * Loads the template validator, after which `Template` validates synchronously (`setDescriptor`,
 * `loadFromJSON`, `validateDescriptor`). The validator lowers every overlay to find where text lands, so the
 * entry leaves it out of what a page loads up front; a compile or `resolveTemplateEffects` loads it too.
 */
export async function loadTemplateValidation(): Promise<void> {
  await import('./services/register-template-validator');
}
export { default as Project } from './core/models/Project';
export { default as Segment } from './core/models/Segment';
export type { ProjectConfig, TemplateDescriptor, Variables, Section, Filter } from './core/types';
export { isFontRef, type FontRef, type FontInput } from './core/fonts';
export { themeCatalog, resolveTheme, type ThemeCatalog, type ThemeSpec } from './core/theme';
export { container } from 'tsyringe';
export { compileBrowser as compile };

export { EffectReferenceSchema, JsonValueSchema } from './schemas/effect-reference.schema';
export type { EffectReference, JsonValue } from './schemas/effect-reference.schema';
export { EffectSectionSchema } from './schemas/section.schemas';
export type { EffectSection } from './schemas/section.schemas';

/** Expand and validate an authoring template, then lower effects to ordinary project_video clips. */
export async function resolveTemplateEffects(
  template: unknown,
  renderer: EffectRenderer,
  options: ResolveTemplateEffectsOptions = {}
): Promise<ResolvedTemplateEffects> {
  const { resolveTemplateEffects: resolve } = await import('./core/resolve-template-effects');

  return resolve(template, renderer, options);
}
export {
  platformCatalog,
  resolvePlatform,
  type DeliveryPlatform,
  type PlatformCatalogEntry,
  type PlatformId,
  type PlatformName,
  type ResolvedPlatform,
  type SafeZone,
} from './core/platforms';
export type {
  EffectRenderResult,
  EffectRenderer,
  ResolveTemplateEffectsOptions,
  ResolvedEffectProvenance,
  ResolvedTemplateEffects,
} from './core/resolve-template-effects';
