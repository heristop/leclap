import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import pc from 'picocolors';
import {
  expandSectionsSafe,
  renderPoster,
  resolveFormat,
  PosterError,
  type FieldInput,
  type PosterResult,
  type TemplateDescriptor,
} from 'ffmpeg-video-composer';
import { inputClash, type ManifestPoster } from './render-manifest.js';
import { hint, success } from './ui.js';

// `leclap render --poster [time]`: a WebP still written next to the render. The time is seconds ("2.5") or
// "m:ss" ("0:03"); with none, `global.poster.at`, then the middle of the first comparison hold.

export interface PosterFlag {
  enabled: boolean;
  at?: number;
}

const SECONDS = /^\d+(?:\.\d+)?$/;
const CLOCK = /^(?:(\d+):)?(\d+):([0-5]?\d(?:\.\d+)?)$/;

function invalid(raw: string): Error {
  return new Error(`--poster expects seconds ("2.5") or m:ss ("0:03"), got "${raw}"`);
}

function seconds(raw: string): number {
  if (SECONDS.test(raw)) return Number(raw);

  const clock = CLOCK.exec(raw);

  if (!clock) throw invalid(raw);

  const [, hours = '0', minutes, rest] = clock;

  return Number(hours) * 3600 + Number(minutes) * 60 + Number(rest);
}

/** The `--poster` flag: absent/false = off, bare = on at the default moment, a value = on at that time. */
export function parsePosterFlag(raw: string | boolean | undefined): PosterFlag {
  if (raw === undefined || raw === false || raw === 'false') return { enabled: false };

  if (raw === true || raw === '' || raw === 'true') return { enabled: true };

  return { enabled: true, at: seconds(raw.trim()) };
}

const STRICT_TIME = /^(?:\d+(?:\.\d+)?|(?:\d+:)?\d+:[0-5]?\d(?:\.\d+)?)$/;

/**
 * The `--poster` value from raw argv. The flag is a boolean: bare `--poster` is on at the default moment,
 * `--poster=<time>` sets the time and `--poster=false` is off. A time after a bare `--poster` is never
 * guessed at (citty would have taken it as the template): it fails, unless it names an existing file.
 */
export function posterFlagFromArgs(
  rawArgs: readonly string[] | undefined,
  parsed: unknown,
  exists: (file: string) => boolean = existsSync
): string | boolean | undefined {
  const raw = rawArgs ?? [];
  const index = raw.findIndex((token) => token === '--poster' || token.startsWith('--poster='));

  if (index < 0) return parsed === true ? true : undefined;

  const token = raw[index];

  if (token.startsWith('--poster=')) return token.slice('--poster='.length);

  const next = raw[index + 1];

  if (next && STRICT_TIME.test(next) && !exists(next)) {
    throw new Error(`--poster ${next}: use --poster=${next} to set the poster time`);
  }

  return true;
}

/** `posterFlagFromArgs`, handing a refused flag to `onError` (which exits). */
export function posterFlagOr(
  rawArgs: readonly string[] | undefined,
  parsed: unknown,
  onError: (message: string) => never
): string | boolean | undefined {
  try {
    return posterFlagFromArgs(rawArgs, parsed);
  } catch (error) {
    return onError(error instanceof Error ? error.message : String(error));
  }
}

/** `out/a.mp4` -> `out/a.webp`. */
export function posterPathFor(output: string): string {
  const { dir, name } = path.parse(output);

  return path.join(dir, `${name}.webp`);
}

/** The poster failed after the video was kept; carries the engine's code and its hint. */
export class PosterFailure extends Error {
  constructor(
    message: string,
    readonly output: string,
    readonly code: string,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'PosterFailure';
  }
}

export interface PosterOutcome {
  path: string;
  at: number;
  sha256: string;
  warnings: string[];
}

/** The render's values and where the faces it declares are read (the project config of the render). */
export interface PosterContext {
  fields?: Record<string, FieldInput>;
  project?: Record<string, unknown>;
  assetsDir?: string;
  fontDirs?: string[];
  /** The format the render selected (`--format`, a `--formats` pass): the composition the poster reads. */
  format?: string;
  /** The files the render reads (bound captures, `--video` clips): the poster never overwrites one. */
  trustedFiles?: string[];
  userVideoPaths?: Record<string, string>;
}

// `<out>.webp` can be a capture of the render (a WebP still named like the output): refused, never overwritten.
function assertPosterIsNotInput(target: string, context: PosterContext): void {
  const clash = inputClash(target, [...(context.trustedFiles ?? []), ...Object.values(context.userVideoPaths ?? {})]);

  if (clash) throw new Error(`--poster ${target} is also an input of this render (${clash}); choose another --output`);
}

/** The template filled and resolved for the format, as the build does: moments are read from the video drawn. */
export function drawnDescriptor(template: TemplateDescriptor, context: PosterContext): TemplateDescriptor {
  const expansion = expandSectionsSafe(template, context.fields, { project: context.project });

  return resolveFormat((expansion.ok ? expansion.data : template) as TemplateDescriptor, context.format).descriptor;
}

/** Writes the poster of `output` when `--poster` is on; a failure throws a PosterFailure naming the kept video. */
export async function writePoster(
  output: string,
  template: TemplateDescriptor,
  flag: PosterFlag,
  context: PosterContext
): Promise<PosterOutcome | undefined> {
  if (!flag.enabled) return undefined;

  const { assetsDir, fontDirs } = context;
  const descriptor = drawnDescriptor(template, context);
  const target = posterPathFor(output);

  try {
    assertPosterIsNotInput(target, context);

    const result: PosterResult = await renderPoster(output, descriptor, {
      at: flag.at,
      out: target,
      assetsDir,
      fontDirs,
    });

    return {
      path: result.path,
      at: result.at,
      sha256: createHash('sha256').update(readFileSync(result.path)).digest('hex'),
      warnings: result.warnings ?? [],
    };
  } catch (error) {
    const known = error instanceof PosterError ? error : undefined;
    const message = error instanceof Error ? error.message : String(error);

    throw new PosterFailure(
      `${message}; the render was kept at ${output}`,
      output,
      known?.code ?? 'poster_failed',
      known?.hint
    );
  }
}

/** The manifest with the poster's path, moment and digest, when one was written. */
export function withPoster<M extends object>(
  manifest: M,
  poster: PosterOutcome | undefined
): M & { poster?: ManifestPoster } {
  if (!poster) return manifest;

  return { ...manifest, poster: { path: poster.path, at: poster.at, sha256: poster.sha256 } };
}

/** The `--json` fields of a written poster. */
export function posterJson(poster: PosterOutcome | undefined): Record<string, unknown> {
  if (!poster) return {};

  return {
    poster: poster.path,
    posterAt: poster.at,
    ...(poster.warnings.length > 0 && { posterWarnings: poster.warnings }),
  };
}

/** The `--json` fields a poster failure adds to `{ ok: false, error }`. */
export function posterFailureJson(error: unknown): Record<string, unknown> {
  if (!(error instanceof PosterFailure)) return {};

  return { output: error.output, code: error.code, hint: error.hint };
}

/** The poster line under the render summary, and the advisories its time raised. */
export function printPoster(poster: PosterOutcome | undefined, quiet: boolean): void {
  if (!poster || quiet) return;

  for (const warning of poster.warnings) console.log(hint(`  ${warning}`));

  console.log(success(`Poster ${pc.dim('→')} ${pc.bold(path.relative(process.cwd(), poster.path) || poster.path)}`));
}

/**
 * Writes the poster, then the manifest. A failed poster still gets the kept video its manifest (without a
 * poster entry) before the failure propagates.
 */
export async function settlePoster<M extends object>(
  produce: () => Promise<PosterOutcome | undefined>,
  manifest: M | undefined,
  write: (manifest: M & { poster?: ManifestPoster }) => void
): Promise<PosterOutcome | undefined> {
  try {
    const poster = await produce();

    if (manifest) write(withPoster(manifest, poster));

    return poster;
  } catch (error) {
    if (manifest) write(manifest);

    throw error;
  }
}
