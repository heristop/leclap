// Loaded on the first compile so importing browser.ts does not fetch the render graph.
import { container } from 'tsyringe';
import type { HtmlWasmLoader } from './core/html/html-engine';
import Template, { assertEffectsResolved, clampResolution } from './core/models/Template';
import type { ProjectConfig, TemplateDescriptor } from './core/types';
import { registerEditorServices, registerModels } from './editor/register-services';
import BrowserEventManager from './platform/BrowserEventManager';
import { renderClientVideo, resolveClientDirector } from './platform/client-compile';
import FFmpegWasmAdapter, { type FFmpegCoreLoader } from './platform/ffmpeg/FFmpegWasmAdapter';
import MusicWasmAdapter from './platform/ffmpeg/MusicWasmAdapter';
import BrowserFilesystemAdapter from './platform/filesystem/BrowserFilesystemAdapter';
import { registerBrowserHtmlRasteriser } from './platform/html/html-rasteriser-browser';
import type AbstractLogger from './platform/logging/AbstractLogger';
import ConsoleLogAdapter from './platform/logging/ConsoleLogAdapter';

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

export type BrowserLoaders = BrowserCompileOptions;

let initialization: Promise<void> | undefined;

async function initializeBrowserPlatform(loadFFmpegCore?: FFmpegCoreLoader): Promise<void> {
  const logger = new ConsoleLogAdapter();
  container.registerInstance('logger', logger);
  const filesystem = new BrowserFilesystemAdapter();
  const ffmpeg = new FFmpegWasmAdapter(filesystem, loadFFmpegCore);

  await ffmpeg.waitForReady();
  logger.info('FFmpeg WASM adapter ready');
  container.registerInstance('ffmpegAdapter', ffmpeg);
  container.registerInstance('filesystemAdapter', filesystem);
  container.registerInstance('musicAdapter', new MusicWasmAdapter());
  registerEditorServices(new BrowserEventManager());
  logger.info('Browser platform initialized');
}

// Google serves browsers woff2, which drawtext cannot read. Report family references before encoding.
function assertFontsResolvable(descriptor: TemplateDescriptor): void {
  const filesystem = container.resolve<BrowserFilesystemAdapter>('filesystemAdapter');
  const refs = filesystem.unresolvableFontRefs(descriptor);

  if (refs.length > 0) {
    throw new Error(
      `a font named by family cannot be resolved in the browser (${refs.join(', ')}): Google only serves it ` +
        'woff2, which drawtext cannot read. Use a bundled font id or a .ttf filename instead.'
    );
  }
}

export async function runBrowserCompilation(
  projectConfig: ProjectConfig,
  templateDescriptor: TemplateDescriptor,
  onProgress?: (progress: number) => void,
  { loadFFmpegCore, loadHtmlWasm }: BrowserCompileOptions = {}
): Promise<string> {
  assertEffectsResolved(templateDescriptor);
  initialization ??= initializeBrowserPlatform(loadFFmpegCore).catch((error: unknown) => {
    // Retry with a fresh adapter if the WASM core failed to load.
    initialization = undefined;
    console.error('Failed to initialize browser platform:', error);

    throw error;
  });
  await initialization;

  if (loadHtmlWasm) registerBrowserHtmlRasteriser(loadHtmlWasm);

  const { descriptor, warning } = clampResolution(templateDescriptor, 'in the browser');

  if (warning) container.resolve<AbstractLogger>('logger').warn(warning);

  const template = new Template();
  const validation = template.setDescriptor(descriptor);

  if (!validation.success) {
    const message = validation.errors?.map((e) => e.message).join(', ') ?? 'Invalid template descriptor';

    throw new Error(`Template validation failed: ${message}`);
  }
  assertFontsResolvable(descriptor);
  registerModels(template);
  const director = resolveClientDirector('browser');
  director.config(projectConfig, descriptor);

  return renderClientVideo(director, onProgress, 'Video compilation failed - no output generated');
}
