import path from 'node:path';
import {
  FormatOrientationSchema,
  FORMAT_RATIOS,
  isBaseFormat,
  parseAspect,
  ResolutionSchema,
  type FieldInput,
  type ProjectConfig,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';
import { parseFormatFlag } from './render-formats.js';
import { acceptedBackdrop, assertBindableMedia, houseEntries, mediaEntries } from './bound-media.js';
import { resolveAssetsDir } from './resolve-assets-dir.js';
import { backdropInput } from './backdrop.js';
import { loadCursorTracks } from './cursor-tracks.js';
import { loadCursorImages } from './cursor-images.js';
import { loadMusicBed, withBedPath, withMusicTrack } from './music-bed.js';
import { assertOutputIsNotInput } from './render-manifest.js';

// Pure assembly of a render's ProjectConfig from CLI flags — kept out of the command so it is unit
// testable without touching the filesystem or the engine.

export interface RenderFlags {
  /** Repeatable `--field key=value`, merged into `fields` (template variables / form values). */
  field?: string[];
  /** Repeatable `--set name=value`: a value for a declared `global.fields` entry (wins over `--field`). */
  set?: string[];
  /** Repeatable `--video section=path`, merged into `userVideoPaths` (paths resolved vs cwd). */
  video?: string[];
  /** `--locale` → `currentLocale`. */
  locale?: string;
  /** `--orientation` → overrides `descriptor.global.orientation` (see withOrientation). */
  orientation?: string;
  /** `--aspect W:H` → sets `descriptor.global.aspect`, a custom frame ratio (see withAspect). */
  aspect?: string;
  /** `--resolution` → overrides `descriptor.global.resolution` (see withResolution). */
  resolution?: string;
  /** `--formats` (several renders, see render-formats.ts): not with `--aspect`. */
  formats?: string;
  /** `--format` → `ProjectConfig.format`: the template's composition for that format (its `formats` override). */
  format?: string;
  /** `--assets` dir override (resolved vs cwd; defaults to `<cwd>/assets`). */
  assets?: string;
  /** `--build` dir override (resolved vs cwd; defaults to `<cwd>/build`). */
  build?: string;
  /** `--deterministic` (default on): bit-exact muxing and pinned encoder threads (engine D5 profile). */
  deterministic?: boolean;
  /** `--qc`: probe and decode the finished video, report findings, exit non-zero on a failure. */
  qc?: boolean;
  /** `--cache <dir>`: per-section render cache (resolved vs cwd). */
  cache?: string;
  /** Repeatable `--fonts <dir>`: directories `global.fonts[].src` may resolve in, after the template's own. */
  fonts?: string[];
  /** `--allow-raw-filters`: trust the template's raw filters instead of the engine's allow-list. */
  allowRawFilters?: boolean;
  /** Values loaded from `--content <file>` (content-file.ts): the lowest-precedence source of `fields`. */
  content?: Record<string, FieldInput>;
  /** `{{ project.* }}` values from `leclap.config.json` (project-file.ts). */
  project?: Record<string, unknown>;
  /** An explicit FFmpeg binary from `leclap.config.json` (`ProjectConfig.ffmpegPath`). */
  ffmpegPath?: string;
  /** The theme object of `brand.theme` in `leclap.config.json`, merged over `global.theme` (withBrandTheme). */
  brandTheme?: Record<string, unknown>;
}

/** The `--content` arg every field-filling command declares. */
export const CONTENT_ARG = {
  content: { type: 'string', description: 'Fill fields from a JSON file (--field and --set win)' },
} as const;

/**
 * Where a template's `global.fonts[].src` paths resolve (ProjectConfig.fontDirs): the template's own
 * directory first, so a src is relative to the template file, then each `--fonts` dir (resolved vs cwd).
 * The engine reads nothing outside these and the assets dir.
 */
export function fontDirsFor(cwd: string, templatePath: string | undefined, fonts: readonly string[] = []): string[] {
  const dirs = [
    ...(templatePath ? [path.dirname(path.resolve(cwd, templatePath))] : []),
    ...fonts.map((dir) => path.resolve(cwd, dir)),
  ];

  return [...new Set(dirs)];
}

// Every value of a repeatable flag, read from raw argv in order. citty parses a repeated string flag
// as last-wins, so `--field a=1 --field b=2` reached the engine as `b=2` alone (and a two-clip
// template could only ever map one --video). Accepts `--name value` and `--name=value`.
export function collectRepeated(rawArgs: readonly string[], name: string): string[] {
  const flag = `--${name}`;
  const values: string[] = [];

  for (const [index, arg] of rawArgs.entries()) {
    if (arg.startsWith(`${flag}=`)) {
      values.push(arg.slice(flag.length + 1));

      continue;
    }

    const next = index + 1 < rawArgs.length ? rawArgs[index + 1] : undefined;

    if (arg === flag && next !== undefined && !next.startsWith('--')) values.push(next);
  }

  return values;
}

// Parse repeatable `key=value` flag values into a record. Splits on the FIRST `=` so values may
// contain `=` (e.g. a URL query). `label` is the flag name, used in the error message.
export function parseKeyValues(pairs: string[] | undefined, label: string): Record<string, string> {
  const out: Record<string, string> = {};

  for (const pair of pairs ?? []) {
    const eq = pair.indexOf('=');

    if (eq === -1) {
      throw new Error(`--${label} expects key=value, got "${pair}"`);
    }

    const key = pair.slice(0, eq).trim();

    if (!key) {
      throw new Error(`--${label} expects key=value, got "${pair}"`);
    }

    out[key] = pair.slice(eq + 1).trim();
  }

  return out;
}

// Assemble the ProjectConfig for a render. buildDir/assetsDir default to cwd-relative dirs; the rest of
// the config is only set when the matching flag was passed, so unset flags leave engine defaults intact.
export function buildProjectConfig(
  cwd: string,
  flags: RenderFlags,
  templatePath?: string
): ProjectConfig & { buildDir: string } {
  const buildDir = flags.build ? path.resolve(cwd, flags.build) : path.resolve(cwd, 'build');
  const assetsDir = flags.assets ? path.resolve(cwd, flags.assets) : path.resolve(cwd, 'assets');

  const config: ProjectConfig & { buildDir: string } = {
    buildDir,
    assetsDir,
    fields: {
      ...flags.content,
      ...parseKeyValues(flags.field, 'field'),
      ...parseKeyValues(flags.set, 'set'),
    },
    ...(flags.allowRawFilters ? { allowRawFilters: true } : {}),
    ...(flags.project ? { project: flags.project } : {}),
    ...(flags.ffmpegPath ? { ffmpegPath: flags.ffmpegPath } : {}),
  };
  const fontDirs = fontDirsFor(cwd, templatePath, flags.fonts);

  if (fontDirs.length > 0) {
    config.fontDirs = fontDirs;
  }

  const videos = parseKeyValues(flags.video, 'video');

  if (Object.keys(videos).length > 0) {
    config.userVideoPaths = Object.fromEntries(
      Object.entries(videos).map(([section, file]) => [section, path.resolve(cwd, file)])
    );
  }

  if (flags.locale) {
    config.currentLocale = flags.locale;
  }

  applyOutputFlags(config, cwd, flags);

  return config;
}

// The output-side flags (determinism, QC, cache, format), set only when passed.
function applyOutputFlags(config: ProjectConfig, cwd: string, flags: RenderFlags): void {
  if (flags.deterministic !== undefined) {
    config.deterministic = flags.deterministic;
  }

  if (flags.qc) {
    config.qc = { content: true };
  }

  if (flags.cache) {
    config.cacheDir = path.resolve(cwd, flags.cache);
  }

  if (flags.formats && flags.aspect) {
    throw new Error('--formats and --aspect both pick the frame: use one of them');
  }

  if (flags.format && flags.aspect) {
    throw new Error('--format and --aspect both pick the frame: use one of them');
  }

  if (flags.format) {
    config.format = parseFormatFlag(flags.format);
  }
}

/**
 * Apply the `--orientation` override to the loaded template. The engine resolves orientation from
 * `descriptor.global.orientation` (TemplateDirector), never from ProjectConfig — the old
 * `videoConfig: { orientation }` forwarding was a silent no-op. Validates against the engine's own
 * enum so a typo fails fast with the flag name instead of a schema error mid-compile.
 */
export function withOrientation(template: TemplateDescriptor, orientation: string | undefined): TemplateDescriptor {
  if (!orientation) {
    return template;
  }

  const parsed = FormatOrientationSchema.safeParse(orientation);

  if (!parsed.success) {
    throw new Error(`--orientation expects ${FormatOrientationSchema.options.join(' | ')}, got "${orientation}"`);
  }

  // A named orientation is the frame: a custom aspect in the template would win over it.
  const { aspect: _aspect, ...global } = template.global ?? {};

  if (isBaseFormat(parsed.data)) return { ...template, global: { ...global, orientation: parsed.data } };

  // Feed, classic, cinema and tall set the frame through its ratio and leave `orientation` as the template's
  // own: it names the frame the template's pixels are written for.
  const [width, height] = FORMAT_RATIOS[parsed.data];

  return { ...template, global: { ...global, aspect: `${width}:${height}` } };
}

/**
 * Apply the `--aspect W:H` override: a custom frame ratio (integers, 1:4 to 4:1). A malformed or out-of-range
 * ratio fails here with the engine's own code (aspect_invalid / aspect_out_of_range), before the compile.
 */
export function withAspect(template: TemplateDescriptor, aspect: string | undefined): TemplateDescriptor {
  if (!aspect) {
    return template;
  }

  const parsed = parseAspect(aspect);

  if ('code' in parsed) {
    throw new Error(`--aspect: ${parsed.code}: ${parsed.message}`);
  }

  return { ...template, global: { ...template.global, aspect: `${parsed.ratio.width}:${parsed.ratio.height}` } };
}

/**
 * Apply the `--resolution` override (720p | 1080p | 4k) to the loaded template, the way `--orientation` does:
 * the engine reads it from `descriptor.global.resolution`. A host-set `videoConfig.scale` still wins.
 */
export function withResolution(template: TemplateDescriptor, resolution: string | undefined): TemplateDescriptor {
  if (!resolution) {
    return template;
  }

  const parsed = ResolutionSchema.safeParse(resolution);

  if (!parsed.success) {
    throw new Error(`--resolution expects ${ResolutionSchema.options.join(' | ')}, got "${resolution}"`);
  }

  return { ...template, global: { ...template.global, resolution: parsed.data } };
}

/** The loaded template with every descriptor override flag applied (`--orientation`, `--aspect`, `--resolution`). */
export function withDescriptorOverrides(
  template: TemplateDescriptor,
  flags: { orientation?: string; aspect?: string; resolution?: string }
): TemplateDescriptor {
  return withResolution(withAspect(withOrientation(template, flags.orientation), flags.aspect), flags.resolution);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function mergeTheme(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown> {
  const entries = Object.entries(over).map(([key, value]): [string, unknown] => {
    const current = base[key];

    return [key, isRecord(current) && isRecord(value) ? mergeTheme(current, value) : value];
  });

  return { ...base, ...Object.fromEntries(entries) };
}

/**
 * Merge the brand theme of `leclap.config.json` (the `theme` object `leclap brand --json` writes) over the
 * template's `global.theme`: the brand wins key by key, the template keeps what the brand does not name.
 */
export function withBrandTheme(
  template: TemplateDescriptor,
  brand: Record<string, unknown> | undefined
): TemplateDescriptor {
  if (!brand) return template;

  const theme = template.global?.theme;
  const current = typeof theme === 'string' ? { extends: theme } : theme;

  return { ...template, global: { ...template.global, theme: mergeTheme(current ?? {}, brand) } };
}

/** The template flags of a render: `--orientation`, `--aspect`, `--resolution`, then the project brand theme. */
export function withTemplateFlags(
  template: TemplateDescriptor,
  flags: Pick<RenderFlags, 'orientation' | 'aspect' | 'resolution' | 'brandTheme'>
): TemplateDescriptor {
  return withBrandTheme(withDescriptorOverrides(template, flags), flags.brandTheme);
}

/**
 * The config with every file a declared `media` field holds bound under its own path (`userVideoPaths`). The
 * engine only probes a source the host vouches for: without the binding, a capture named in `--content` keeps
 * an unknown size, so a comparison draws no highlight or zoom on it and cannot refuse one that is too short.
 * The same files, and only them, are `trustedFiles`: readable outside the assets dir. `--video` bindings win.
 */
export function bindMedia<
  T extends {
    fields?: unknown;
    project?: unknown;
    userVideoPaths?: Record<string, string>;
    trustedFiles?: string[];
  },
>(config: T, template: TemplateDescriptor): T {
  const files = mediaEntries(template, config.fields).map((entry) => entry.file);

  if (files.length === 0) return config;

  return {
    ...config,
    userVideoPaths: { ...Object.fromEntries(files.map((file) => [file, file])), ...config.userVideoPaths },
    // Readable by exact path (the pane reads its capture through the staged-file check). Checked first by
    // assertBindableMedia: regular files, inside the project, images or videos.
    trustedFiles: [...new Set([...(config.trustedFiles ?? []), ...files])],
  };
}

/** Where bindChecked reads the content's files: the project root, the content folder, and the output to protect. */
export interface BindPlace {
  root?: string;
  base?: string;
  outputAbs?: string;
}

// The pointer tracks and the cursor image the content names, read so the engine never opens a path the content names:
// what the render config takes, and the image files to trust. Throws one error listing every refusal.
async function cursorInputs(fields: unknown, project: unknown, root: string, base: string) {
  const tracks = await loadCursorTracks(fields, root, base, project);
  const skins = await loadCursorImages(fields, root, base, project);
  const refusals = [...tracks.refusals, ...skins.refusals];

  if (refusals.length > 0) throw new Error(refusals.map((refusal) => `${refusal.path}: ${refusal.message}`).join('\n'));

  const files = Object.values(skins.images).map((image) => image.path);

  return {
    files,
    config: {
      ...(Object.keys(tracks.tracks).length > 0 && { cursorTracks: tracks.tracks }),
      ...(files.length > 0 && { cursorImages: skins.images }),
    },
  };
}

// The music bed the content or the project file names, read; throws one error listing why it was refused. The config
// then holds the checked real path in place of the string written, and the file is the one to trust. A library track
// is no file: `true` is written out as the default track, and the engine plays the track by its id.
async function musicInput<T extends { fields?: unknown; project?: unknown }>(
  fields: unknown,
  config: T,
  root: string,
  base: string
): Promise<{ config: T; files: string[] }> {
  const { bed, refusals } = await loadMusicBed(fields, root, base, config.project);

  if (refusals.length > 0) throw new Error(refusals.map((refusal) => `${refusal.path}: ${refusal.message}`).join('\n'));

  const checked = withMusicTrack(fields === config.fields ? config : { ...config, fields });

  return bed ? { config: withBedPath(checked, bed), files: [bed.real] } : { config: checked, files: [] };
}

/**
 * bindMedia after checking every file the content names (R19): what render, snapshot and compare bind. The
 * content's paths become the real paths that were checked, so the engine reads the very file that passed. The
 * house-style files the content names (logo beat, corner mark) are trusted the same way, though never probed (R43).
 * The pointer tracks the walkthrough sides name are read the same way and handed over as `cursorTracks`, and the cursor
 * image a `cursor.skin` names as `cursorImages` (its real path trusted). The backdrop, from the content or the project
 * file, becomes its checked real path too.
 * The root defaults to the working directory. With `outputAbs`, an output that is one of the bound files (by real path) is refused: the render would
 * overwrite the capture it reads. A relative capture path is read against `base`, the content file's folder (default:
 * the working directory).
 */
export async function bindChecked<
  T extends {
    fields?: unknown;
    project?: unknown;
    assetsDir?: string;
    userVideoPaths?: Record<string, string>;
    trustedFiles?: string[];
  },
>(config: T, template: TemplateDescriptor, place: BindPlace = {}): Promise<T> {
  const { root = process.cwd(), outputAbs, base = process.cwd() } = place;
  const cursor = await cursorInputs(config.fields, config.project, root, base);
  const fields = await assertBindableMedia(template, config.fields, root, base);
  const music = await musicInput(fields, config, root, base);
  const backdrop = await backdropInput(music.config, template, {
    assetsDir: config.assetsDir ?? resolveAssetsDir(process.cwd()),
    accepted: acceptedBackdrop(fields),
  });
  const media = bindMedia(backdrop.config, template);
  const house = houseEntries(fields).map((entry) => entry.file);
  const trusted = [...house, ...cursor.files, ...music.files, ...backdrop.files];
  const bound =
    trusted.length === 0
      ? media
      : { ...media, trustedFiles: [...new Set([...(media.trustedFiles ?? []), ...trusted])] };

  assertOutputIsNotInput(outputAbs, bound.trustedFiles ?? []);

  return { ...bound, ...cursor.config };
}

/** The `--preview` value from raw argv, so `--preview=gif` is seen as a value (citty would read a boolean). */
export function previewFlagFromArgs(
  rawArgs: readonly string[] | undefined,
  parsed: unknown
): string | boolean | undefined {
  const token = (rawArgs ?? []).find((item) => item.startsWith('--preview='));

  if (token) return token.slice('--preview='.length);

  return parsed === true ? true : undefined;
}
