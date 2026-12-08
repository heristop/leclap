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
import type { Poster } from '@/schemas/poster.schemas';
import { CAPTION_FADE } from '@/schemas/evidence-mode-rules';
import { fpsOf, sectionHolds } from '@/core/timing/section-holds';
import { snapshotMoments } from '@/core/timing/snapshot-times';
import { resolveThemeDescriptor } from '@/core/theme/resolve';
import { videoTimeline } from '@/core/timing/video-timeline';
import type { TemplateDescriptor } from '@/core/types';
import { selectedFfmpeg, selectedFfprobe } from '../platform/ffmpeg/selected-binaries';
import { nodeFontLoader } from './geometry/node-geometry';
import { templateFaces } from './geometry/label-fit';
import { declaredFontFaces, templateFontSpecs } from '@/core/html/template-fonts';
import { createNodeHtmlRasteriser } from './html-node/html-rasteriser-node';

type FontLoader = ReturnType<typeof nodeFontLoader>;

const run = promisify(execFile);
const WEBP_QUALITY = '88';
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

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The first comparison hold in output time (`comparisonHoldSpan` placed in its section); undefined without one. */
export function firstHold(descriptor: TemplateDescriptor): { from: number; to: number } | undefined {
  return sectionHolds(descriptor).at(0);
}

const WALKTHROUGH_CUE = 'walkthrough';
const WALKTHROUGH_STEP_CUES = /^step[2-9]$/;
const WALKTHROUGH_POSTER_DELAY = 1;

/**
 * The first walkthrough step in output time: the `walkthrough` cue to the next step's cue (`step2`..), or, for the
 * last step, where the next section starts to show (a transition overlaps the two). Undefined without the cue.
 */
export function firstWalkthroughSpan(descriptor: TemplateDescriptor): { start: number; end: number } | undefined {
  const { cues, sections } = videoTimeline(descriptor);
  const first = cues.find((cue) => cue.name === WALKTHROUGH_CUE);

  if (!first) return undefined;

  const section = sections.find((placed) => placed.name === first.section && placed.end > first.time);
  const next = cues
    .filter((cue) => cue.section === first.section && WALKTHROUGH_STEP_CUES.test(cue.name) && cue.time > first.time)
    .map((cue) => cue.time);
  const following = section === undefined ? undefined : sections[sections.indexOf(section) + 1];
  const shown = Math.min(section?.end ?? first.time, following?.start ?? Infinity);
  const end = Math.max(first.time, Math.min(...next, shown));

  return { start: first.time, end: Number(end.toFixed(6)) };
}

/**
 * The middle of the first comparison hold, in output time; else one second into the first walkthrough step, held
 * on its caption at full opacity (faded in, not yet fading out); without either, the middle of the video.
 */
export function defaultPosterTime(descriptor: TemplateDescriptor): number {
  const hold = firstHold(descriptor);

  if (hold) return Number(((hold.from + hold.to) / 2).toFixed(6));

  const step = firstWalkthroughSpan(descriptor);

  if (step) {
    const latest = Math.max(step.start + CAPTION_FADE, step.end - CAPTION_FADE);

    return Number(Math.min(step.start + WALKTHROUGH_POSTER_DELAY, latest).toFixed(6));
  }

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

function placed(requested: number, info: Probe, fps: number): { at: number; warnings: string[] } {
  const lastFrame = Math.max(0, info.duration - 1 / fps);

  if (requested <= lastFrame) return { at: requested, warnings: [] };

  return {
    // Rounded DOWN to the millisecond: rounding up (0.9667 -> 0.967) seeks past the last frame, and FFmpeg then
    // writes an empty file without failing.
    at: Math.floor(lastFrame * 1000) / 1000,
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
