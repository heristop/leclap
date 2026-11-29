import path from 'node:path';
import {
  FormatOrientationSchema,
  FORMAT_RATIOS,
  isBaseFormat,
  parseAspect,
  ResolutionSchema,
  type ProjectConfig,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';
import { parseFormatFlag } from './render-formats.js';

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
}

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
    fields: { ...parseKeyValues(flags.field, 'field'), ...parseKeyValues(flags.set, 'set') },
    ...(flags.allowRawFilters ? { allowRawFilters: true } : {}),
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
