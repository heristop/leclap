import {
  FORMAT_NAMES,
  ResolutionSchema,
  expandSectionsSafe,
  resolveFormat,
  usesFormats,
  type FormatName,
} from 'ffmpeg-video-composer';
import { z } from 'zod';
import { fieldValues, type FieldArgs } from './field-values.js';

// compose_video `format`: one story, several formats. The template is resolved to the requested
// format's composition (its `formats` override and `$format` values, after partial expansion) BEFORE
// validation, the descriptor guard and the render, so the guard checks exactly what renders: a format
// patch cannot slip a filter value past the media-dir sandbox.

export const formatArg = z
  .enum(FORMAT_NAMES as [FormatName, ...FormatName[]])
  .optional()
  .describe(
    'Output format to render (landscape | portrait | square | feed | classic | cinema | tall): the template composition for that format ' +
      '(its `formats` override and `$format` values). Default: the template orientation.'
  );

export const resolutionArg = ResolutionSchema.optional().describe(
  'Output resolution (the short side): 720p | 1080p | 4k, overriding the template global.resolution. landscape 1080p ' +
    'is 1920x1080, portrait 1080x1920, feed (4:5) 1080x1350; the layout is the same, sharper. Default: the template resolution (720p; ' +
    'square 1080p). 4k is 3840x2160 (about 3x the time and 5x the memory of 720p) and is refused with effect_output_incompatible when the template has Remotion effects, which render 1280x720.'
);

type FormatResult<A> = A | { isError: true; content: [{ type: 'text'; text: string }] };

/**
 * The compose request as it renders: refused when its template no longer matches `expectedRevision`,
 * else with the template resolved to the requested format.
 */
export function prepareComposeTemplate<
  A extends {
    template: Record<string, unknown>;
    format?: string;
    fields?: FieldArgs;
    expectedRevision?: string;
    resolution?: string;
  },
>(args: A, revisionOf: (template: Record<string, unknown>) => string): FormatResult<A> {
  if (args.expectedRevision && revisionOf(args.template) !== args.expectedRevision) {
    const text = 'revision_conflict: template changed; validate the current JSON first.';

    return { isError: true, content: [{ type: 'text', text }] };
  }

  const formatted = applyComposeFormat(args);

  if (args.resolution === undefined || 'isError' in formatted) return formatted;

  const { template } = formatted;
  const global = (template.global ?? {}) as Record<string, unknown>;

  return { ...formatted, template: { ...template, global: { ...global, resolution: args.resolution } } };
}

/**
 * `args` with its template resolved to the requested format; unchanged when neither applies. The sections are
 * expanded with the call's values first, so repeated sections and scopes hold what the render would draw.
 */
export function applyComposeFormat<
  A extends { template: Record<string, unknown>; format?: string; fields?: FieldArgs },
>(args: A): FormatResult<A> {
  if (args.format === undefined && !usesFormats(args.template)) return args;

  const expansion = expandSectionsSafe(args.template, fieldValues(args.fields));
  const expanded = expansion.ok ? expansion.data : args.template;
  const { descriptor, issues } = resolveFormat(expanded as Record<string, unknown>, args.format);

  if (issues.length === 0) return { ...args, template: descriptor };

  const text = `Template format: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`;

  return { isError: true, content: [{ type: 'text', text }] };
}
