// React-Native entry point — runs the core in Hermes, driving the native FFmpeg CLI engine.
// Mirrors browser.ts, swapping the WASM/IndexedDB adapters for the native-engine + expo-file-system
// adapters. The engine (the `leclap-ffmpeg` Expo module) is injected by the app so the core never
// imports Expo/app code.
import 'reflect-metadata';
import { container } from 'tsyringe';
import TemplateDirector from './director/TemplateDirector';
import TemplateConcreteBuilder from './director/TemplateConcreteBuilder';
import FilesystemExpoAdapter from './platform/filesystem/FilesystemExpoAdapter';
import FFmpegDeviceAdapter, { type NativeEngine } from './platform/ffmpeg/FFmpegDeviceAdapter';
import MusicFFmpegAdapter from './platform/ffmpeg/MusicFFmpegAdapter';
import AssetManager from './editor/managers/AssetManager';
import VariableManager from './editor/managers/VariableManager';
import MapManager from './editor/managers/MapManager';
import FilterManager from './editor/managers/FilterManager';
import FormattersManager from './editor/managers/FormatterManager';
import Segment from './core/models/Segment';
import AbstractLogger from './platform/logging/AbstractLogger';
import BrowserEventManager from './platform/BrowserEventManager';
import VideoEditor from './editor/VideoEditor';
import MusicComposer from './editor/MusicComposer';
import AnimationComposer from './editor/AnimationComposer';
import Project from './core/models/Project';
import Template, {
  assertEffectsResolved,
  clampResolution,
  oversizedFourKFrame,
  setResolutionPlatform,
  supportedResolutions,
} from './core/models/Template';
import { HTML_RASTERISER, type HtmlRasteriser } from './core/html/html-rasteriser';
import type { ProjectConfig, TemplateDescriptor } from './core/types';

class ReactNativeLogger extends AbstractLogger {
  debug(message: string): void {
    console.debug(`[FFmpeg Video Composer] ${message}`);
  }

  info(message: string): void {
    console.info(`[FFmpeg Video Composer] ${message}`);
  }

  warn(message: string): void {
    console.warn(`[FFmpeg Video Composer] ${message}`);
  }

  error(message: string): void {
    console.error(`[FFmpeg Video Composer] ${message}`);
  }
}

// The device encoders are not probed for 4k frames: refused here (clamped by compileReactNative) unless the host
// declares `ProjectConfig.supportedResolutions` with 4k for that compile.
setResolutionPlatform('device');

let isInitialized = false;

function registerAdapters(logger: AbstractLogger, engine: NativeEngine): void {
  const fileSystem = new FilesystemExpoAdapter();
  const ffmpegAdapter = new FFmpegDeviceAdapter(engine);
  const musicAdapter = new MusicFFmpegAdapter();

  container.registerInstance('logger', logger);
  container.registerInstance('ffmpegAdapter', ffmpegAdapter);
  container.registerInstance('filesystemAdapter', fileSystem);
  container.registerInstance('musicAdapter', musicAdapter);
}

function registerServices(): void {
  container.register('AssetManager', { useClass: AssetManager });
  container.register('VariableManager', { useClass: VariableManager });
  container.register('MapManager', { useClass: MapManager });
  container.register('FilterManager', { useClass: FilterManager });
  container.register('FormattersManager', { useClass: FormattersManager });

  container.registerInstance('eventManager', new BrowserEventManager());

  container.register('VideoEditor', { useClass: VideoEditor });
  container.register('MusicComposer', { useClass: MusicComposer });
  container.register('AnimationComposer', { useClass: AnimationComposer });
  container.register('TemplateConcreteBuilder', { useClass: TemplateConcreteBuilder });
  container.register('TemplateDirector', { useClass: TemplateDirector });
}

function initializePlatform(engine: NativeEngine): void {
  if (isInitialized) {
    return;
  }

  registerAdapters(new ReactNativeLogger(), engine);
  registerServices();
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

function validateTemplate(
  template: Template,
  templateDescriptor: TemplateDescriptor,
  supported: ReadonlyArray<NonNullable<ProjectConfig['supportedResolutions']>[number]>
): void {
  const validation = template.setDescriptor(templateDescriptor, { supportedResolutions: supported });

  if (!validation.success) {
    const message = validation.errors?.map((e) => e.message).join(', ') ?? 'Invalid template descriptor';

    throw new CompileError(`Template validation failed: ${message}`, 'validation');
  }
}

interface CompilationContext {
  eventManager: BrowserEventManager;
  logger: AbstractLogger;
  ffmpegAdapter: FFmpegDeviceAdapter;
  filesystemAdapter: FilesystemExpoAdapter;
  project: Project;
  template: Template;
}

// DI first, with the browser's manual-instantiation fallback (decorators may be flaky under Metro).
function resolveDirector(ctx: CompilationContext): TemplateDirector {
  try {
    container.resolve(MusicComposer);
    container.resolve(TemplateConcreteBuilder);

    return container.resolve(TemplateDirector);
  } catch {
    const { eventManager, logger, ffmpegAdapter, filesystemAdapter, project, template } = ctx;
    const musicComposer = new MusicComposer(project, template, logger, ffmpegAdapter, filesystemAdapter);
    const variableManager = new VariableManager(template, project);
    const animationComposer = new AnimationComposer({
      project,
      template,
      logger,
      ffmpegAdapter,
      filesystemAdapter,
      variableManager,
    });
    const videoEditor = new VideoEditor(
      project,
      template,
      musicComposer,
      animationComposer,
      logger,
      ffmpegAdapter,
      filesystemAdapter
    );
    const concreteBuilder = new TemplateConcreteBuilder(project, logger, ffmpegAdapter, filesystemAdapter);

    return new TemplateDirector(eventManager, videoEditor, {
      concreteBuilder,
      musicComposer,
      project,
      template,
      logger,
      ffmpegAdapter,
      filesystemAdapter,
    });
  }
}

interface CompilationEvents {
  getError: () => unknown;
  detach: () => void;
}

// Wire progress + error listeners on the event bus; returns the captured-error getter + a detach cleanup.
function wireCompilationEvents(
  eventManager: BrowserEventManager,
  onProgress?: (progress: number) => void
): CompilationEvents {
  const emitter = eventManager.connect();
  let compilationError: unknown = null;
  function onProgressEvent(fraction: unknown): void {
    return onProgress?.(typeof fraction === 'number' ? fraction : 0);
  }

  function onStopped(err: unknown): void {
    compilationError = err;
  }

  emitter.on('task-stopped', onStopped);
  emitter.on('compilation-progress', onProgressEvent);

  return {
    getError: () => compilationError,
    detach: () => {
      emitter.off?.('task-stopped', onStopped);
      emitter.off?.('compilation-progress', onProgressEvent);
    },
  };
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

  const ctx: CompilationContext = {
    eventManager: container.resolve<BrowserEventManager>('eventManager'),
    logger: container.resolve<AbstractLogger>('logger'),
    ffmpegAdapter: container.resolve<FFmpegDeviceAdapter>('ffmpegAdapter'),
    filesystemAdapter: container.resolve<FilesystemExpoAdapter>('filesystemAdapter'),
    project: new Project(),
    template: new Template(),
  };

  container.registerInstance('project', ctx.project);
  container.registerInstance('template', ctx.template);
  container.registerInstance('segment', new Segment());

  return compileDeclared(ctx, projectConfig, templateDescriptor, onProgress);
}

// A 4K frame OpenH264 refuses (cinema 21:9, a 4:1 aspect) is lowered to 1080p like an undeclared 4K, with a
// warning, instead of failing at encoder init. Other device encoders have no such limit measured.
function frameTooLarge(projectConfig: ProjectConfig, descriptor: TemplateDescriptor): string | undefined {
  if (projectConfig.codecConfig?.videoCodec !== 'libopenh264') return undefined;

  return oversizedFourKFrame((descriptor as { global?: Parameters<typeof oversizedFourKFrame>[0] }).global);
}

async function compileDeclared(
  ctx: CompilationContext,
  projectConfig: ProjectConfig,
  templateDescriptor: TemplateDescriptor,
  onProgress?: (progress: number) => void
): Promise<string | null> {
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

  if (warning) ctx.logger.warn(warning);

  validateTemplate(ctx.template, descriptor, supported);

  const { getError, detach } = wireCompilationEvents(ctx.eventManager, onProgress);

  const director = resolveDirector(ctx);
  director.config(projectConfig, descriptor);

  try {
    const outputPath = await director.construct();

    if (!outputPath) {
      throw getError() ?? new Error('Video compilation failed — no output generated');
    }

    return outputPath;
  } catch (error) {
    throw asEngineError(error);
  } finally {
    detach();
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
