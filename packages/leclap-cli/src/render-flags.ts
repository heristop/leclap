import type { FieldInput } from 'ffmpeg-video-composer';
import { collectRepeated, type RenderFlags } from './render-args.js';

// Every value of a repeatable flag. They come from raw argv, because citty keeps only the last value
// of a repeated flag; programmatic callers that invoke run() without rawArgs fall back to the parsed one.
function repeatedFlag(rawArgs: readonly string[] | undefined, parsed: unknown, name: string): string[] {
  if (rawArgs) return collectRepeated(rawArgs, name);

  return [parsed].flat().filter((value): value is string => typeof value === 'string');
}

/** The parsed args of `leclap render` this module reads. */
export interface RenderArgs extends Pick<
  RenderFlags,
  'locale' | 'orientation' | 'aspect' | 'resolution' | 'format' | 'formats' | 'assets' | 'build'
> {
  field?: unknown;
  set?: unknown;
  video?: unknown;
  fonts?: unknown;
  deterministic?: boolean;
  qc?: boolean;
  cache?: string;
  allowRawFilters?: boolean;
}

/** The parsed `leclap render` args of a run, as the flags `buildProjectConfig` reads. */
export function renderFlags(
  args: RenderArgs,
  rawArgs: readonly string[] | undefined,
  content: Record<string, FieldInput>
): RenderFlags {
  return {
    field: repeatedFlag(rawArgs, args.field, 'field'),
    set: repeatedFlag(rawArgs, args.set, 'set'),
    video: repeatedFlag(rawArgs, args.video, 'video'),
    locale: args.locale,
    orientation: args.orientation,
    resolution: args.resolution,
    aspect: args.aspect,
    format: args.format,
    formats: args.formats,
    assets: args.assets,
    build: args.build,
    deterministic: args.deterministic,
    qc: args.qc,
    cache: args.cache,
    fonts: repeatedFlag(rawArgs, args.fonts, 'fonts'),
    allowRawFilters: args.allowRawFilters,
    content,
  };
}
