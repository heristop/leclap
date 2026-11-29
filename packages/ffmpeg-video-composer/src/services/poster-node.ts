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
import { escapeHtml } from '@/core/html/html-entities';
import { HTML_LAYER_DENSITY, inlineImages, prepareHtmlLayer } from '@/core/html/html-layer';
import type { HtmlRasteriser, RasterFont } from '@/core/html/html-rasteriser';
import type { ComparisonLayout } from '@/schemas/layout.schemas';
import type { Poster } from '@/schemas/poster.schemas';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { snapshotMoments } from '@/core/timing/snapshot-times';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';
import { selectedFfmpeg, selectedFfprobe } from '../platform/ffmpeg/selected-binaries';
import { nodeFontLoader } from './geometry/node-geometry';
import { templateFaces } from './geometry/label-fit';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { createNodeHtmlRasteriser } from './html-node/html-rasteriser-node';

const run = promisify(execFile);
const WEBP_QUALITY = '88';
const DEFAULT_FPS = 30;
export const WEBP_MISSING = /Unknown encoder 'libwebp'|Encoder \(codec webp\) not found|Unrecognized option 'quality'/i;

export const WEBP_UNAVAILABLE_HINT =
  'set `ffmpeg` in leclap.config.json to a build with libwebp (a discovered leclap.config.json cannot set `ffmpeg`: ' +
  'pass it with --config, or set LECLAP_FFMPEG_PATH)';

export type PosterErrorCode = 'poster_webp_unavailable' | 'poster_failed';

export class PosterError extends Error {
  constructor(
    message: string,
    readonly code: PosterErrorCode,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'PosterError';
  }
}

type Bag = Record<string, unknown>;

interface Sectioned {
  index: number;
  layout?: unknown;
}

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function fpsOf(descriptor: unknown): number {
  const fps = isBag(descriptor) && isBag(descriptor.global) ? descriptor.global.fps : undefined;

  return typeof fps === 'number' && fps > 0 ? fps : DEFAULT_FPS;
}

/**
 * The first comparison hold in output time: its section start + the overview pass + `hold.at`, and its length.
 * Read the descriptor AFTER repeat expansion and comparison durations, so a repeated comparison counts as real
 * sections. Undefined without a hold.
 */
export function firstHold(descriptor: TemplateDescriptor): { from: number; seconds: number } | undefined {
  const timeline = videoTimeline(descriptor);
  const sections: unknown[] = isBag(descriptor) && Array.isArray(descriptor.sections) ? descriptor.sections : [];
  const fps = fpsOf(descriptor);

  for (const placed of timeline.sections) {
    const raw = sections[placed.index] as Sectioned | undefined;
    const layout = isBag(raw) && isBag(raw.layout) ? raw.layout : undefined;

    if (layout?.type !== 'comparison' || !layout.hold) continue;

    const { overview } = comparisonTimeline(layout as unknown as ComparisonLayout, fps);
    const hold = layout.hold as { at: number; for: number };

    return { from: placed.start + overview + hold.at, seconds: hold.for };
  }

  return undefined;
}

/** The middle of the first comparison hold, in output time; without a hold, the middle of the video. */
export function defaultPosterTime(descriptor: TemplateDescriptor): number {
  const hold = firstHold(descriptor);

  if (hold) return Number((hold.from + hold.seconds / 2).toFixed(6));

  return Number((videoTimeline(descriptor).duration / 2).toFixed(6));
}

function posterOf(descriptor: unknown): Poster | undefined {
  const global = isBag(descriptor) ? descriptor.global : undefined;

  return isBag(global) && isBag(global.poster) ? global.poster : undefined;
}

/** The poster moment: `at` as given, else `global.poster.at` (seconds or a time reference), else the default. */
export function posterTime(descriptor: TemplateDescriptor, at?: number): number {
  if (at !== undefined) return at;

  const authored = posterOf(descriptor)?.at;

  if (authored === undefined) return defaultPosterTime(descriptor);

  return snapshotMoments(descriptor, { at: [authored] }).at(0)?.time ?? defaultPosterTime(descriptor);
}

interface Probe {
  width: number;
  height: number;
  duration: number;
}

async function probe(video: string, fallbackDuration: number): Promise<Probe> {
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

function clock(seconds: number): string {
  const whole = Math.round(seconds);

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The size the bar prints next to "MB": megabytes of 1 000 000 bytes, one decimal. */
export function posterMegabytes(bytes: number): string {
  return (bytes / 1_000_000).toFixed(1);
}

const PLACEHOLDER = /\{\{\s*poster\.(name|duration|megabytes|progress)\s*\}\}/g;

function fillFooter(html: string, values: Record<string, string>): string {
  return html.replace(PLACEHOLDER, (_match, name: string) => escapeHtml(values[name]));
}

let rasteriser: HtmlRasteriser | undefined;

/** Where the faces the template declares (global.fonts) are read: the font directories, then the assets. */
export interface FontRoots {
  assetsDir?: string;
  fontDirs?: string[];
}

async function rasteriseFooter(
  footer: NonNullable<Poster['footer']>,
  values: Record<string, string>,
  width: number,
  descriptor: TemplateDescriptor,
  target: { file: string } & FontRoots
): Promise<void> {
  const { file, ...dirs } = target;
  const global = isBag(descriptor) ? descriptor.global : undefined;
  const family = defaultHtmlFamily(global);
  const prepared = prepareHtmlLayer(
    { html: fillFooter(footer.html, values), css: footer.css, width, height: footer.height },
    family,
    declaredFontFaces(templateFontSpecs(global))
  );
  const { load: loadFont } = await templateFaces(global, { loadFont: nodeFontLoader(), ...dirs });
  const fonts = await Promise.all(prepared.faces.map(async (face) => ({ ...face, data: await loadFont(face.file) })));

  if (fonts.some((font) => font.data === null)) {
    throw new PosterError('a bundled font of the poster footer could not be read', 'poster_failed');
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

function encodeArgs(video: string, at: number, out: string, footer?: { png: string; height: number }): string[] {
  const input = ['-y', '-ss', at.toFixed(3), '-i', video];
  const encode = ['-frames:v', '1', '-c:v', 'libwebp', '-quality', WEBP_QUALITY, '-update', '1', out];

  // WebP stores BT.601 YUV and the render is BT.709: re-encoded into BT.601, else every colour shifts (the footer
  // path goes through the overlay's own conversion).
  if (!footer) return [...input, '-vf', 'scale=out_color_matrix=bt601:out_range=tv,format=yuv420p', ...encode];

  const stacked =
    `[0:v]pad=w=iw:h=ih+${footer.height}:x=0:y=0:color=black[p];` +
    `[1:v]scale=iw/${HTML_LAYER_DENSITY}:ih/${HTML_LAYER_DENSITY}[f];[p][f]overlay=x=0:y=main_h-overlay_h:format=auto`;

  return [...input, '-i', footer.png, '-filter_complex', stacked, ...encode];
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
}

export interface PosterResult {
  path: string;
  /** Seconds of the frame the poster shows (clamped to the last frame when the request was past the end). */
  at: number;
  warnings?: string[];
}

function placed(requested: number, info: Probe, fps: number): { at: number; warnings: string[] } {
  const lastFrame = Math.max(0, info.duration - 1 / fps);

  if (requested <= lastFrame) return { at: requested, warnings: [] };

  return {
    at: Number(lastFrame.toFixed(3)),
    warnings: [
      `poster time ${requested}s is past the end of the video (${info.duration.toFixed(2)}s): using the last frame`,
    ],
  };
}

async function withFooter(
  video: string,
  descriptor: TemplateDescriptor,
  footer: NonNullable<Poster['footer']>,
  info: Probe,
  frame: { at: number; out: string } & FontRoots
): Promise<void> {
  const { at, out, ...dirs } = frame;
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-poster-'));

  try {
    const png = path.join(scratch, 'footer.png');
    const { size } = await fs.stat(video);
    const values = {
      name: path.basename(video),
      duration: clock(info.duration),
      megabytes: posterMegabytes(size),
      progress: (info.duration > 0 ? Math.min(1, at / info.duration) : 0).toFixed(3),
    };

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
    await withFooter(video, descriptor, footer, info, {
      at,
      out: options.out,
      assetsDir: options.assetsDir,
      fontDirs: options.fontDirs,
    });

    return result;
  }

  await encode(encodeArgs(video, at, options.out));

  return result;
}
