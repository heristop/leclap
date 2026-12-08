// The browser poster: one frame of the finished render, encoded as a WebP by the same FFmpeg arguments Node runs
// (core/poster/poster-plan), through the adapter the compile registered. The WASM core has libwebp, so there is
// no canvas fallback. Loaded on demand by browser.ts (renderPosterBrowser); the HTML rasteriser behind the footer
// loads with it.
import { container } from 'tsyringe';
import { defaultHtmlFamily } from '@/core/html/html-fonts';
import type { HtmlWasmLoader } from '@/core/html/html-engine';
import { HTML_LAYER_DENSITY, inlineImages, prepareHtmlLayer } from '@/core/html/html-layer';
import type { HtmlRasteriser, RasterFont } from '@/core/html/html-rasteriser';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import {
  PosterError,
  WEBP_MISSING,
  encodeArgs,
  fillFooter,
  footerValues,
  isBag,
  placed,
  posterOf,
  posterTime,
  type PosterProbe,
} from '@/core/poster/poster-plan';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { fpsOf } from '@/core/timing/section-holds';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';
import type { Poster } from '../../schemas/poster.schemas';
import { canvasOfGlobal } from '../../services/geometry/canvas';
import { hasVirtualFilesystem, type default as AbstractFFmpeg } from '../ffmpeg/AbstractFFmpeg';
import { FFMPEG_CORE_VERSION } from '../ffmpeg/ffmpeg-core';
import type AbstractFilesystem from '../filesystem/AbstractFilesystem';
import { createBrowserHtmlRasteriser } from '../html/html-rasteriser-browser';

export interface BrowserPosterOptions {
  /** Seconds of the frame; else `global.poster.at`, else the default moment. */
  at?: number;
  /** What `{{ poster.name }}` prints: the file name of the export. */
  name: string;
  /** What `{{ poster.megabytes }}` prints; read from the filesystem when absent. */
  sizeBytes?: number;
  /** Loads the rasteriser's WebAssembly; required only for a template with a footer. */
  loadHtmlWasm?: HtmlWasmLoader;
  /** Reads a font file by name (registry faces and the template's own); null when it cannot be read. */
  loadFont?: (file: string) => Promise<Uint8Array | null>;
}

export interface BrowserPosterResult {
  bytes: Uint8Array;
  /** Seconds of the frame the poster shows (clamped to the last frame when the request was past the end). */
  at: number;
  warnings?: string[];
}

const SCRATCH_DIR = '/tmp/poster';

// Two calls in the same millisecond must not share a scratch folder.
let scratchCounter = 0;

export const WEBP_UNAVAILABLE_BROWSER_HINT = `this FFmpeg core has no WebP encoder: serve @ffmpeg/core ${FFMPEG_CORE_VERSION}`;

/** The footer cannot be drawn here: the poster is written without it. */
class FooterUnavailableError extends Error {}

const rasterisers = new WeakMap<HtmlWasmLoader, HtmlRasteriser>();

function rasteriserFor(loadWasm: HtmlWasmLoader): HtmlRasteriser {
  const known = rasterisers.get(loadWasm);

  if (known) return known;

  const created = createBrowserHtmlRasteriser(loadWasm);

  rasterisers.set(loadWasm, created);

  return created;
}

async function probe(ffmpeg: AbstractFFmpeg, video: string, descriptor: TemplateDescriptor): Promise<PosterProbe> {
  const infos = await ffmpeg.getInfos(video);
  const canvas = canvasOfGlobal(isBag(descriptor.global) ? descriptor.global : undefined);
  const duration = infos.duration !== null && infos.duration > 0 ? infos.duration : videoTimeline(descriptor).duration;

  // The WASM probe reads the duration from the log and no size: the footer is as wide as the render's canvas.
  return { width: infos.width ?? canvas.width, height: infos.height ?? canvas.height, duration };
}

async function rasteriseFooter(
  footer: NonNullable<Poster['footer']>,
  values: Record<string, string>,
  width: number,
  descriptor: TemplateDescriptor,
  options: Pick<BrowserPosterOptions, 'loadHtmlWasm' | 'loadFont'>
): Promise<Uint8Array> {
  if (!options.loadHtmlWasm) {
    throw new FooterUnavailableError('the poster footer needs `loadHtmlWasm` (the rasteriser WebAssembly)');
  }

  const global = isBag(descriptor) ? descriptor.global : undefined;
  const prepared = prepareHtmlLayer(
    { html: fillFooter(footer.html, values), css: footer.css, width, height: footer.height },
    defaultHtmlFamily(global),
    declaredFontFaces(templateFontSpecs(global))
  );
  const read = options.loadFont ?? (async () => null);
  const fonts = await Promise.all(prepared.faces.map(async (face) => ({ ...face, data: await read(face.file) })));

  if (fonts.some((font) => font.data === null)) {
    throw new FooterUnavailableError('a font of the poster footer could not be read (no network or font cache)');
  }

  const raster = await rasteriserFor(options.loadHtmlWasm).render({
    element: inlineImages(prepared.element, new Map()),
    width,
    height: footer.height,
    density: HTML_LAYER_DENSITY,
    fonts: fonts as RasterFont[],
  });

  return raster.png;
}

async function encode(ffmpeg: AbstractFFmpeg, args: string[]): Promise<void> {
  try {
    await ffmpeg.execute(args.join(' '));
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);

    if (WEBP_MISSING.test(detail)) {
      throw new PosterError(
        'this FFmpeg has no WebP encoder (libwebp)',
        'poster_webp_unavailable',
        WEBP_UNAVAILABLE_BROWSER_HINT
      );
    }

    throw new PosterError(`the poster could not be encoded: ${detail.trim().split('\n').at(-1)}`, 'poster_failed');
  }
}

interface FooterPlan {
  descriptor: TemplateDescriptor;
  info: PosterProbe;
  at: number;
  /** The video, for the size the footer prints. */
  video: string;
  /** Where the strip is written. */
  file: string;
  options: BrowserPosterOptions;
  filesystem: AbstractFilesystem;
  /** Collects what the poster says about itself: a footer left out is said here. */
  notes: string[];
}

// The footer strip written to `plan.file`, ready to stack; undefined (with a note) when it cannot be drawn.
async function stackedFooter(
  footer: Poster['footer'],
  plan: FooterPlan
): Promise<{ png: string; height: number } | undefined> {
  if (!footer || footer.height <= 0) return undefined;

  const { options, filesystem } = plan;

  try {
    const sizeBytes = options.sizeBytes ?? (await filesystem.readFile(plan.video)).byteLength;
    const values = footerValues(options.name, sizeBytes, plan.info, plan.at);
    const png = await rasteriseFooter(footer, values, plan.info.width, plan.descriptor, options);

    await filesystem.writeFile(plan.file, png);

    return { png: plan.file, height: footer.height };
  } catch (error) {
    if (!(error instanceof FooterUnavailableError)) throw error;

    plan.notes.push(`${error.message}: the poster has no footer`);

    return undefined;
  }
}

async function dropScratch(ffmpeg: AbstractFFmpeg, filesystem: AbstractFilesystem, files: string[]): Promise<void> {
  await Promise.all(
    files.map(async (file) => {
      await filesystem.unlink(file).catch(() => null);

      if (hasVirtualFilesystem(ffmpeg)) await ffmpeg.deleteFile(file).catch(() => null);
    })
  );
}

/**
 * The WebP poster of the video a compile wrote at `outputPath` (in the browser filesystem): the frame at
 * `options.at`, else `global.poster.at`, else the middle of the first hold. A time past the end is clamped to the
 * last frame, with a warning. `descriptor` is the expanded, format-resolved template the video was rendered from.
 * Throws a PosterError (`poster_webp_unavailable` for a core without libwebp).
 */
export async function renderPosterInBrowser(
  outputPath: string,
  descriptor: TemplateDescriptor,
  options: BrowserPosterOptions
): Promise<BrowserPosterResult> {
  const ffmpeg = container.resolve<AbstractFFmpeg>('ffmpegAdapter');
  const filesystem = container.resolve<AbstractFilesystem>('filesystemAdapter');
  const info = await probe(ffmpeg, outputPath, descriptor);
  const { at, warnings } = placed(posterTime(descriptor, options.at), info, fpsOf(descriptor));
  const footer = posterOf(resolveThemeDescriptor(descriptor))?.footer;
  scratchCounter += 1;

  const scratch = `${SCRATCH_DIR}/${Date.now().toString(36)}-${scratchCounter.toString(36)}`;
  const out = `${scratch}/poster.webp`;
  const footerPng = `${scratch}/footer.png`;
  const notes = [...warnings];

  try {
    const stacked = await stackedFooter(footer, {
      descriptor,
      info,
      at,
      video: outputPath,
      file: footerPng,
      options,
      filesystem,
      notes,
    });

    await encode(ffmpeg, encodeArgs(outputPath, at, out, stacked));

    const bytes = await filesystem.readFile(out);

    // FFmpeg exits 0 with an empty file when the seek lands past the last frame: a failure, not a poster.
    if (bytes.byteLength === 0) {
      throw new PosterError('the poster could not be encoded: ffmpeg wrote no frame', 'poster_failed');
    }

    return { bytes, at, ...(notes.length > 0 && { warnings: notes }) };
  } finally {
    await dropScratch(ffmpeg, filesystem, [out, footerPng]);
  }
}
