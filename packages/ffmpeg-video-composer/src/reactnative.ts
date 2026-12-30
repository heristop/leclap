// React-Native entry point — runs the core in Hermes, driving the native FFmpeg CLI engine.
// Mirrors browser.ts, swapping the WASM/IndexedDB adapters for the native-engine + expo-file-system
// adapters. The engine (the `leclap-ffmpeg` Expo module) is injected by the app so the core never
// imports Expo/app code.
import 'reflect-metadata';
import { container } from 'tsyringe';
import { registerEditorServices, registerModels } from './editor/register-services';
import { renderClientVideo, resolveClientDirector } from './platform/client-compile';
import ConsoleLogAdapter from './platform/logging/ConsoleLogAdapter';
import FilesystemExpoAdapter from './platform/filesystem/FilesystemExpoAdapter';
import FFmpegDeviceAdapter, { type NativeEngine } from './platform/ffmpeg/FFmpegDeviceAdapter';
import MusicFFmpegAdapter from './platform/ffmpeg/MusicFFmpegAdapter';
import type AbstractLogger from './platform/logging/AbstractLogger';
import BrowserEventManager from './platform/BrowserEventManager';
import Template, {
  assertEffectsResolved,
  clampResolution,
  oversizedFourKFrame,
  setResolutionPlatform,
  supportedResolutions,
} from './core/models/Template';
import { HTML_RASTERISER, type HtmlRasteriser } from './core/html/html-rasteriser';
import type { ProjectConfig, TemplateDescriptor } from './core/types';

// The device encoders are not probed for 4k frames: refused here (clamped by compileReactNative) unless the host
// declares `ProjectConfig.supportedResolutions` with 4k for that compile.
setResolutionPlatform('device');

let isInitialized = false;

function initializePlatform(engine: NativeEngine): void {
  if (isInitialized) return;

  container.registerInstance('logger', new ConsoleLogAdapter());
  container.registerInstance('filesystemAdapter', new FilesystemExpoAdapter());
  container.registerInstance('ffmpegAdapter', new FFmpegDeviceAdapter(engine));
  container.registerInstance('musicAdapter', new MusicFFmpegAdapter());
  registerEditorServices(new BrowserEventManager());
  isInitialized = true;
}

/**
 * What failed, as a typed kind a host can branch on instead of reading the message: `validation` (the template
 * is refused: it would fail again at any size) or `engine` (the render itself failed: the encoder would not
 * open, a filter or the FFmpeg run errored, a cancel). An error with no kind did not come from a render.
 */
export type CompileErrorKind = 'validation' | 'engine';

export class CompileError extends Error {
  constructor(
    message: string,
    readonly kind: CompileErrorKind
  ) {
    super(message);
    this.name = 'CompileError';
  }
}

function asEngineError(error: unknown): CompileError {
  if (error instanceof CompileError) return error;

  return new CompileError(error instanceof Error ? error.message : String(error), 'engine');
}

/**
 * Registers what draws HTML layers (`inputs[].type: "html"`): Hermes has no WebAssembly, so the app hands
 * in a rasteriser that posts each layer to a hidden WebView running dist/html-rasteriser.html
 * (createRasterSession / readRasterReply speak its messages). Without one, such templates fail validation
 * with html_unavailable.
 */
export function registerHtmlRasteriser(rasteriser: HtmlRasteriser): void {
  container.registerInstance<HtmlRasteriser>(HTML_RASTERISER, rasteriser);
}

// A 4K frame OpenH264 refuses (cinema 21:9, a 4:1 aspect) is lowered to 1080p like an undeclared 4K, with a
// warning, instead of failing at encoder init. Other device encoders have no such limit measured.
function frameTooLarge(projectConfig: ProjectConfig, descriptor: TemplateDescriptor): string | undefined {
  if (projectConfig.codecConfig?.videoCodec !== 'libopenh264') return undefined;

  return oversizedFourKFrame((descriptor as { global?: Parameters<typeof oversizedFourKFrame>[0] }).global);
}

/**
 * Compile a template entirely on-device. `engine` is the native `leclap-ffmpeg` module (run/probe).
 * Returns the output file path, or null on failure.
 */
export async function compileReactNative(
  projectConfig: ProjectConfig,
  templateDescriptor: TemplateDescriptor,
  engine: NativeEngine,
  onProgress?: (progress: number) => void
): Promise<string | null> {
  assertEffectsResolved(templateDescriptor);
  initializePlatform(engine);

  const template = new Template();
  registerModels(template);

  // The device encoders render 1080p (square templates render 1080x1080 on device by default); 4K only when the
  // host declared it for THIS compile (`projectConfig.supportedResolutions`, carried down to the build and the
  // validation, never shared state), else it falls back to 1080p with a warning.
  const supported = projectConfig.supportedResolutions ?? supportedResolutions('device');
  const tooLarge = supported.includes('4k') ? frameTooLarge(projectConfig, templateDescriptor) : undefined;
  const { descriptor, warning } = clampResolution(
    templateDescriptor,
    'on device',
    tooLarge ? supported.filter((resolution) => resolution !== '4k') : supported,
    tooLarge ? `makes a ${tooLarge} frame, over what the on-device encoder opens` : undefined
  );

  if (warning) container.resolve<AbstractLogger>('logger').warn(warning);

  const validation = template.setDescriptor(descriptor, { supportedResolutions: supported });

  if (!validation.success) {
    const message = validation.errors?.map((e) => e.message).join(', ') ?? 'Invalid template descriptor';

    throw new CompileError(`Template validation failed: ${message}`, 'validation');
  }

  const director = resolveClientDirector('device');
  director.config(projectConfig, descriptor);

  try {
    return await renderClientVideo(director, onProgress, 'Video compilation failed — no output generated');
  } catch (error) {
    throw asEngineError(error);
  }
}

export { default as FFmpegDeviceAdapter, type NativeEngine } from './platform/ffmpeg/FFmpegDeviceAdapter';
export { default as FilesystemExpoAdapter } from './platform/filesystem/FilesystemExpoAdapter';
export type { ProjectConfig, TemplateDescriptor, Section, Filter } from './core/types';
export type { HtmlRaster, HtmlRasteriser, HtmlRasterRequest } from './core/html/html-rasteriser';
export {
  createRasterSession,
  readRasterReply,
  type RasterPageReply,
  type RasterRenderMessage,
  type RasterSession,
} from './core/html/raster-messages';
export { HTML_RENDERER_VERSION } from './core/html/html-engine';
export { isFontRef, type FontRef, type FontInput } from './core/fonts';
export { themeCatalog, resolveTheme, type ThemeCatalog, type ThemeSpec } from './core/theme';

export { EffectReferenceSchema, JsonValueSchema } from './schemas/effect-reference.schema';
export type { EffectReference, JsonValue } from './schemas/effect-reference.schema';
export { EffectSectionSchema } from './schemas/section.schemas';
export type { EffectSection } from './schemas/section.schemas';
export { resolveTemplateEffects } from './core/resolve-template-effects';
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
// Auto-captions: transcript time mapping, pinning and the pin record (core/captions/transcript-exports.ts).
export * from './core/captions/transcript-exports';
