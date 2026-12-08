// Node only: the poster `leclap render --poster` writes next to the video. One frame of the render is
// encoded as a WebP (quality 88); an optional HTML footer strip is rasterised like an HTML layer and
// stacked under the frame with pad + overlay. The default moment is the middle of the first comparison
// hold, the frame an evidence reader looks for. FFmpeg is spawned through the selected adapter's binaries.
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { defaultHtmlFamily } from '@/core/html/html-fonts';
import { HTML_LAYER_DENSITY, inlineImages, prepareHtmlLayer } from '@/core/html/html-layer';
import type { HtmlRasteriser, RasterFont } from '@/core/html/html-rasteriser';
import type { Poster } from '@/schemas/poster.schemas';
import { fpsOf } from '@/core/timing/section-holds';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';
import { selectedFfmpeg, selectedFfprobe } from '../platform/ffmpeg/selected-binaries';
import { nodeFontLoader } from './geometry/node-geometry';
import { templateFaces } from './geometry/label-fit';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { createNodeHtmlRasteriser } from './html-node/html-rasteriser-node';
import {
  PosterError,
  WEBP_MISSING,
  encodeArgs,
  fillFooter,
  isBag,
  footerValues,
  placed,
  posterOf,
  posterTime,
  type PosterProbe,
} from '../core/poster/poster-plan';

export {
  PosterError,
  WEBP_MISSING,
  defaultPosterTime,
  firstHold,
  firstWalkthroughSpan,
  posterMegabytes,
  posterTime,
  type PosterErrorCode,
} from '../core/poster/poster-plan';

type FontLoader = ReturnType<typeof nodeFontLoader>;

const run = promisify(execFile);
export const WEBP_UNAVAILABLE_HINT =
  'set `ffmpeg` in leclap.config.json to a build with libwebp (a discovered leclap.config.json cannot set `ffmpeg`: ' +
  'pass it with --config, or set LECLAP_FFMPEG_PATH)';

async function probe(video: string, fallbackDuration: number): Promise<PosterProbe> {
  const { stdout } = await run(selectedFfprobe(), [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:format=duration',
    '-of',
    'json',
    video,
  ]);
  const data = JSON.parse(stdout) as {
    streams?: Array<{ width: number; height: number }>;
    format?: { duration?: string };
  };
  const stream = data.streams?.at(0);
  const duration = Number(data.format?.duration);

  if (!stream) throw new PosterError(`${video} has no video stream`, 'poster_failed');

  return {
    width: stream.width,
    height: stream.height,
    duration: Number.isFinite(duration) && duration > 0 ? duration : fallbackDuration,
  };
}

let rasteriser: HtmlRasteriser | undefined;

/** Where the faces the template declares (global.fonts) are read: the font directories, then the assets. */
export interface FontRoots {
  assetsDir?: string;
  fontDirs?: string[];
  /** Reads a registry face by file name; defaults to the Node loader (bundled, then the font cache, then a download). */
  loadFont?: FontLoader;
}

/** The footer's faces could not be read: the poster is written without the footer. */
class FooterFontsError extends Error {}

async function rasteriseFooter(
  footer: NonNullable<Poster['footer']>,
  values: Record<string, string>,
  width: number,
  descriptor: TemplateDescriptor,
  target: { file: string } & FontRoots
): Promise<void> {
  const { file, loadFont: reader = nodeFontLoader(), ...dirs } = target;
  const global = isBag(descriptor) ? descriptor.global : undefined;
  const family = defaultHtmlFamily(global);
  const prepared = prepareHtmlLayer(
    { html: fillFooter(footer.html, values), css: footer.css, width, height: footer.height },
    family,
    declaredFontFaces(templateFontSpecs(global))
  );
  const { load: loadFont } = await templateFaces(global, { loadFont: reader, ...dirs });
  const fonts = await Promise.all(prepared.faces.map(async (face) => ({ ...face, data: await loadFont(face.file) })));

  if (fonts.some((font) => font.data === null)) {
    throw new FooterFontsError('a font of the poster footer could not be read');
  }

  rasteriser ??= createNodeHtmlRasteriser();
  const raster = await rasteriser.render({
    element: inlineImages(prepared.element, new Map()),
    width,
    height: footer.height,
    density: HTML_LAYER_DENSITY,
    fonts: fonts as RasterFont[],
  });

  await fs.writeFile(file, raster.png);
}

async function encode(args: string[]): Promise<void> {
  try {
    await run(selectedFfmpeg(), ['-hide_banner', '-loglevel', 'error', ...args]);
  } catch (error) {
    const failure = error as { stderr?: string; message: string };
    // An empty stderr (a crash, a missing binary) says nothing: the spawn's own message does.
    const stderr = failure.stderr?.trim() ? failure.stderr : failure.message;

    if (WEBP_MISSING.test(stderr)) {
      throw new PosterError(
        'this FFmpeg has no WebP encoder (libwebp)',
        'poster_webp_unavailable',
        WEBP_UNAVAILABLE_HINT
      );
    }

    throw new PosterError(`the poster could not be encoded: ${stderr.trim().split('\n').at(-1)}`, 'poster_failed');
  }

  // FFmpeg exits 0 with an empty file when the seek lands past the last frame: that is a failure, not a poster.
  const out = args.at(-1) as string;
  const size = await fs.stat(out).then(
    (stat) => stat.size,
    () => 0
  );

  if (size === 0) throw new PosterError('the poster could not be encoded: ffmpeg wrote no frame', 'poster_failed');
}

export interface PosterResult {
  path: string;
  /** Seconds of the frame the poster shows (clamped to the last frame when the request was past the end). */
  at: number;
  warnings?: string[];
}

async function withFooter(
  video: string,
  descriptor: TemplateDescriptor,
  footer: NonNullable<Poster['footer']>,
  info: PosterProbe,
  frame: { at: number; out: string } & FontRoots
): Promise<void> {
  const { at, out, ...dirs } = frame;
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-poster-'));

  try {
    const png = path.join(scratch, 'footer.png');
    const { size } = await fs.stat(video);
    const values = footerValues(path.basename(video), size, info, at);

    await rasteriseFooter(footer, values, info.width, descriptor, { file: png, ...dirs });
    await encode(encodeArgs(video, at, out, { png, height: footer.height }));
  } finally {
    await fs.rm(scratch, { recursive: true, force: true });
  }
}

/**
 * Writes the WebP poster of `video` to `options.out`: the frame at `options.at`, else `global.poster.at`,
 * else the middle of the first hold. A time past the end is clamped to the last frame, with a warning.
 * Throws a PosterError (`poster_webp_unavailable` for an FFmpeg without libwebp).
 */
export async function renderPoster(
  video: string,
  descriptor: TemplateDescriptor,
  options: { at?: number; out: string } & FontRoots
): Promise<PosterResult> {
  const info = await probe(video, videoTimeline(descriptor).duration);
  const { at, warnings } = placed(posterTime(descriptor, options.at), info, fpsOf(descriptor));
  // The footer is styled like an HTML layer, so its `$color.*` / `$font.*` tokens follow the theme.
  const footer = posterOf(resolveThemeDescriptor(descriptor))?.footer;
  const result = { path: options.out, at, ...(warnings.length > 0 && { warnings }) };

  await fs.mkdir(path.dirname(options.out), { recursive: true });

  if (footer && footer.height > 0) {
    try {
      await withFooter(video, descriptor, footer, info, {
        at,
        out: options.out,
        assetsDir: options.assetsDir,
        fontDirs: options.fontDirs,
        loadFont: options.loadFont,
      });

      return result;
    } catch (error) {
      if (!(error instanceof FooterFontsError)) throw error;

      // Offline, or behind a proxy that fails the download: the frame is still the poster. Said, never silent.
      await encode(encodeArgs(video, at, options.out));

      return {
        ...result,
        warnings: [...(result.warnings ?? []), `${error.message} (no network or font cache): the poster has no footer`],
      };
    }
  }

  await encode(encodeArgs(video, at, options.out));

  return result;
}
