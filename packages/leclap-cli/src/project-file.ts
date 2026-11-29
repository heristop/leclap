import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { ProjectFileSchema, type ProjectFile, type TemplateDescriptor } from 'ffmpeg-video-composer';
import { prepare } from './content-file.js';
import { withBrandTheme, type RenderFlags } from './render-args.js';

const FFMPEG_PATH_ENV = 'LECLAP_FFMPEG_PATH';

// `leclap.config.json`: the defaults of a project, found by walking up from the working directory. The
// precedence is flag > file > default: a file only fills what the user did not pass. Paths in it are
// relative to the file's own directory, so the project behaves the same from any subfolder.

export const PROJECT_FILE_NAME = 'leclap.config.json';

/** The `--config` arg every command that reads the project file declares. */
export const CONFIG_ARG = {
  config: { type: 'string', description: `Project file (default: ${PROJECT_FILE_NAME} in this or a parent dir)` },
} as const;

export interface LoadedProjectFile {
  file: ProjectFile;
  /** The directory of the file: what its relative paths resolve against. */
  dir: string;
  /** The `theme` object read from `brand.theme`, when the file names one. */
  theme?: Record<string, unknown>;
  /** The `evidence` block, its paths that name a file next to the project file made absolute. */
  evidence?: Record<string, unknown>;
  /** Found by walking up from the working directory, not named with `--config`. */
  discovered?: boolean;
}

/** The project file for `cwd`: `explicit` (`--config`, must exist), else the nearest one above `cwd`, else null. */
export function findProjectFile(cwd: string, explicit?: string): string | null {
  if (explicit !== undefined) {
    const resolved = path.resolve(cwd, explicit);

    if (!existsSync(resolved)) throw new Error(`--config: ${explicit} not found`);

    return resolved;
  }

  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, PROJECT_FILE_NAME);

    if (existsSync(candidate)) return candidate;

    if (path.dirname(dir) === dir) return null;
  }
}

/** The project root: the folder of `leclap.config.json` (`--config`, else the nearest above `cwd`), else `cwd`. */
export function projectRoot(cwd: string, explicit?: string): string {
  const file = findProjectFile(cwd, explicit);

  return file ? path.dirname(file) : path.resolve(cwd);
}

function parseJson(file: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(`${file} is not valid JSON (${reason})`);
  }
}

// The theme object of `leclap brand`: `brand.theme.json` nests it under `global.theme`, `--json` under `theme`.
async function readTheme(file: string): Promise<Record<string, unknown>> {
  const parsed = parseJson(file, await fs.readFile(file, 'utf8')) as {
    theme?: unknown;
    global?: { theme?: unknown };
  } | null;
  const theme = parsed?.theme ?? parsed?.global?.theme;

  if (typeof theme !== 'object' || theme === null) throw new Error(`${file} has no theme object`);

  return theme as Record<string, unknown>;
}

export async function loadProjectFile(file: string): Promise<LoadedProjectFile> {
  const dir = path.dirname(file);
  const parsed = ProjectFileSchema.safeParse(parseJson(file, await fs.readFile(file, 'utf8')));

  if (!parsed.success) {
    const problems = parsed.error.issues.map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`);

    throw new Error(`${file}: ${problems.join('; ')}`);
  }

  const themeFile = parsed.data.brand?.theme;
  const { evidence } = parsed.data;

  return {
    file: parsed.data,
    dir,
    ...(themeFile !== undefined && { theme: await readTheme(path.resolve(dir, themeFile)) }),
    ...(evidence !== undefined && { evidence: (await prepare(evidence, dir)) as Record<string, unknown> }),
  };
}

/** `--config` resolved and loaded, or null when the project has no file. */
export async function projectFileFor(cwd: string, explicit?: string): Promise<LoadedProjectFile | null> {
  const found = findProjectFile(cwd, explicit);

  return found === null ? null : { ...(await loadProjectFile(found)), discovered: explicit === undefined };
}

// A font package's directory, found from the project's own node_modules and never downloaded.
function packageDir(name: string, dir: string): string {
  try {
    return path.dirname(createRequire(path.join(dir, PROJECT_FILE_NAME)).resolve(`${name}/package.json`));
  } catch (error) {
    if ((error as { code?: string }).code !== 'MODULE_NOT_FOUND') throw error;

    throw new Error(`fonts: ${name} is not installed (looked from ${dir}); add it to the project's dependencies`);
  }
}

function fontDirs(fonts: NonNullable<ProjectFile['fonts']>, dir: string): string[] {
  if (typeof fonts === 'string') return [path.resolve(dir, fonts)];

  if (Array.isArray(fonts)) return fonts.map((entry) => path.resolve(dir, entry));

  return [packageDir(fonts.package, dir)];
}

// `{{ project.* }}`: the free values, plus the brand (paths absolute), viewports, locale and the typed
// `evidence` block (the house style a template's merged scope reads) the file sets.
function projectValues({ file, dir, evidence }: LoadedProjectFile): Record<string, unknown> | undefined {
  const brand = file.brand && Object.fromEntries(Object.entries(file.brand).map(([k, v]) => [k, path.resolve(dir, v)]));
  const values = {
    ...file.project,
    ...(brand && { brand }),
    ...(file.viewports && { viewports: file.viewports }),
    ...(file.locale && { locale: file.locale }),
    ...(evidence && { evidence }),
  };

  return Object.keys(values).length === 0 ? undefined : values;
}

function ffmpegPathOf(ffmpeg: string, dir: string): string {
  return ffmpeg.includes('/') || ffmpeg.includes('\\') ? path.resolve(dir, ffmpeg) : ffmpeg;
}

export interface ProjectFileOptions {
  /** Apply the file's `ffmpeg` (default true; `validate` never does). */
  ffmpeg?: boolean;
  /**
   * A packaged template has no directory of its own to bring fonts from: its font dirs are the project file's
   * `fonts`, then `--fonts`, instead of `--fonts` replacing the file's.
   */
  appendFonts?: boolean;
}

// The font dirs of the render: `--fonts` when passed, else the file's; both (file first) with `appendFonts`.
function fontsOf(flags: RenderFlags, { file, dir }: LoadedProjectFile, append: boolean): string[] {
  const passed = flags.fonts ?? [];
  const fromFile = file.fonts === undefined ? [] : fontDirs(file.fonts, dir);

  if (append) return [...fromFile, ...passed];

  return passed.length > 0 ? passed : fromFile;
}

// What the file fills when the user passed no flag for it.
function unsetDefaults(flags: RenderFlags, loaded: LoadedProjectFile, options: ProjectFileOptions): RenderFlags {
  const { file, dir } = loaded;

  function pick<K extends keyof RenderFlags>(key: K, value: RenderFlags[K] | undefined) {
    return flags[key] === undefined && value !== undefined ? { [key]: value } : {};
  }

  const fonts = fontsOf(flags, loaded, options.appendFonts ?? false);

  return {
    ...pick('locale', file.locale),
    ...pick('assets', file.assets && path.resolve(dir, file.assets)),
    ...pick('build', file.build && path.resolve(dir, file.build)),
    ...(fonts.length > 0 && { fonts }),
  };
}

/** The flags with the project file's defaults filled in; flags the user passed are kept as they are. */
export function applyProjectFile(
  flags: RenderFlags,
  loaded: LoadedProjectFile | null,
  options: ProjectFileOptions = {}
): RenderFlags {
  if (loaded === null) return flags;

  const project = projectValues(loaded);

  return {
    ...flags,
    ...unsetDefaults(flags, loaded, options),
    ...(loaded.file.ffmpeg !== undefined && { ffmpegPath: ffmpegPathOf(loaded.file.ffmpeg, loaded.dir) }),
    ...(project && { project }),
    ...(loaded.theme && { brandTheme: loaded.theme }),
  };
}

// The project file with its `ffmpeg` dropped unless it may apply. Only `--config` (or the user's own
// LECLAP_FFMPEG_PATH) chooses the binary: a file merely found above the working directory never does, so a
// repository cannot make `leclap` run a program it ships. `validate` never applies it.
function withFfmpegPolicy(loaded: LoadedProjectFile | null, use: boolean): LoadedProjectFile | null {
  const ffmpeg = loaded?.file.ffmpeg;

  if (!loaded || ffmpeg === undefined) return loaded;

  if (use && !loaded.discovered) return loaded;

  if (use) {
    console.warn(
      `${path.join(loaded.dir, PROJECT_FILE_NAME)}: ignoring ffmpeg "${ffmpeg}": a project file found in the ` +
        'working directory never chooses the binary; pass --config <file> or set LECLAP_FFMPEG_PATH to use it'
    );
  }

  return { ...loaded, file: { ...loaded.file, ffmpeg: undefined } };
}

/**
 * `--config` (or the nearest project file) applied to the flags: one call for a command to make. The project
 * `ffmpeg` is exported as LECLAP_FFMPEG_PATH, which the engine's Node ffmpeg/ffprobe spawns and detection read
 * (platform/ffmpeg/binary-override.ts), so it is set before the engine initialises. `ffmpeg: false` (validate)
 * never applies it.
 */
export async function withProjectFile(
  flags: RenderFlags,
  cwd: string,
  explicit?: string,
  options: ProjectFileOptions = {}
): Promise<RenderFlags> {
  const loaded = withFfmpegPolicy(await projectFileFor(cwd, explicit), options.ffmpeg ?? true);
  const applied = applyProjectFile(flags, loaded, options);

  if (applied.ffmpegPath) process.env[FFMPEG_PATH_ENV] = applied.ffmpegPath;

  return applied;
}

/** The template with the project's `brand.theme` merged over its `global.theme` (previews match `render`). */
export async function withProjectTheme<T extends TemplateDescriptor>(
  template: T,
  cwd: string,
  explicit?: string
): Promise<T> {
  return withBrandTheme(template, (await projectFileFor(cwd, explicit))?.theme) as T;
}
