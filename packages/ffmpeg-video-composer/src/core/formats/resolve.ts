// One story, several formats: resolves a descriptor for ONE output format, before any other pass
// (after partial expansion; before theme, motion tokens and time references). In order:
//   1. every `$format` marker of the authored descriptor resolves to the format's value;
//   2. `formats[format]` is deep-merged over `global` and over the sections it names (core/formats/merge.ts);
//   3. markers the patch itself carried resolve; `formats` is dropped; `global.orientation` becomes the format.
// A descriptor with neither `formats` nor a marker is returned untouched (same object), so templates that
// do not use formats lower to byte-identical filtergraphs.

import { FORMAT_FALLBACK, FORMAT_RATIOS, baseFormatOf, isBaseFormat } from '../aspect';
import { rebaseBranches } from './reframe';
import { authoredOrientation, effectiveOrientation } from '../platforms';
import {
  FORMAT_NAMES,
  containsMarker,
  isFormatName,
  isPlainObject,
  joinPath,
  markerFormats,
  resolveMarkers,
  tagLeaves,
  untaggedMode,
  type FormatName,
  type MarkerMode,
} from './marker';
import { mergePatch, removes, unknownTarget, withoutRemove, type PatchContext } from './merge';
import type { ValidationError } from '../../services/validation/types';

type Loose = Record<string, unknown>;

const OVERRIDE_KEYS = ['global', 'sections'];

export interface FormatResolution<T> {
  descriptor: T;
  format: FormatName;
  issues: ValidationError[];
}

/** Whether the descriptor declares `formats` or writes any `$format` marker. */
export function usesFormats(descriptor: unknown): boolean {
  return isPlainObject(descriptor) && (descriptor.formats !== undefined || containsMarker(descriptor));
}

function stringField(source: Loose | undefined, key: string): string | undefined {
  const value = source?.[key];

  return typeof value === 'string' ? value : undefined;
}

/** The format a descriptor renders when none is requested: its aspect, global.orientation, the platform's, else landscape. */
export function baseFormat(descriptor: unknown): FormatName {
  const global = isPlainObject(descriptor) && isPlainObject(descriptor.global) ? descriptor.global : undefined;
  const orientation = effectiveOrientation({
    orientation: stringField(global, 'orientation'),
    aspect: stringField(global, 'aspect'),
    platform: stringField(global, 'platform'),
  });

  if (isFormatName(orientation)) return orientation;

  // A custom ratio is the nearest of the three base formats for markers and overrides.
  return orientation === undefined ? 'landscape' : baseFormatOf(orientation);
}

/** The `formats` key an override is read from: the format's own, else its nearest base format's. */
export function overrideKey(formats: unknown, format: FormatName, mode: MarkerMode = 'full'): FormatName | undefined {
  const answering = untaggedMode(mode);

  if (!isPlainObject(formats) || answering === 'default') return undefined;

  const names = answering === 'exact' ? [format] : [format, FORMAT_FALLBACK[format]];

  return names.find((name) => Object.hasOwn(formats, name));
}

/** The formats a descriptor declares: its base format, every `formats` key and every format a marker names. */
export function declaredFormats(descriptor: unknown): FormatName[] {
  const formats = isPlainObject(descriptor) && isPlainObject(descriptor.formats) ? descriptor.formats : {};
  const named = markerFormats(descriptor);

  return FORMAT_NAMES.filter(
    (name) => name === baseFormat(descriptor) || Object.hasOwn(formats, name) || named.has(name)
  );
}

function shapeIssue(path: string, message: string, hint: string): ValidationError {
  return { path, message, code: 'format_override_invalid', hint, kind: 'judgement' };
}

// Every `$when` inside the overrides: a gate is evaluated on the template's elements, before the formats apply,
// so one written in an override would never be read and its element would always be drawn.
function whenFindings(node: unknown, path: string): ValidationError[] {
  if (Array.isArray(node)) return node.flatMap((entry, index) => whenFindings(entry, joinPath(path, index)));

  if (!isPlainObject(node)) return [];

  return Object.entries(node).flatMap(([key, value]): ValidationError[] => {
    if (key !== '$when') return whenFindings(value, joinPath(path, key));

    return [
      {
        path: joinPath(path, key),
        message: '$when is not read inside formats: the element would be drawn whatever its gate',
        code: 'when_in_format',
        hint: 'Put the $when on the element in the template itself; a byId patch of a gated element follows its gate.',
        kind: 'judgement',
      },
    ];
  });
}

/** The override for `format`, after checking the `formats` block's own shape. */
function overrideFor(
  formats: unknown,
  format: FormatName,
  issues: ValidationError[],
  mode: MarkerMode = 'full'
): Loose | undefined {
  if (formats === undefined) return undefined;

  if (!isPlainObject(formats)) {
    issues.push(shapeIssue('formats', '"formats" must be an object keyed by format', 'Use { "portrait": { … } }.'));

    return undefined;
  }

  for (const key of Object.keys(formats).filter((name) => !isFormatName(name) && !name.startsWith('_'))) {
    issues.push(unknownTarget(joinPath('formats', key), 'format', key, [...FORMAT_NAMES]));
  }

  issues.push(...whenFindings(formats, 'formats'));

  const source = overrideKey(formats, format, mode);

  if (source === undefined) return undefined;

  const override = formats[source];

  if (!isPlainObject(override)) {
    issues.push(
      shapeIssue(`formats.${source}`, 'A format override must be an object', 'Use { "global": …, "sections": … }.')
    );

    return undefined;
  }

  for (const key of Object.keys(override).filter((name) => !OVERRIDE_KEYS.includes(name) && !name.startsWith('_'))) {
    issues.push(unknownTarget(`formats.${source}.${key}`, 'override key', key, OVERRIDE_KEYS));
  }

  return override;
}

function sectionName(section: unknown): string | undefined {
  return isPlainObject(section) && typeof section.name === 'string' ? section.name : undefined;
}

function patchSections(sections: unknown, patches: unknown, path: string, ctx: PatchContext): unknown {
  if (!isPlainObject(patches) || !Array.isArray(sections)) {
    if (patches !== undefined) {
      ctx.issues.push(shapeIssue(path, '"sections" must map section names to patches', 'Use { "<name>": { … } }.'));
    }

    return sections;
  }

  const known = sections.map(sectionName).filter((name): name is string => name !== undefined);

  for (const name of Object.keys(patches).filter((key) => !known.includes(key))) {
    ctx.issues.push(unknownTarget(joinPath(path, name), 'section', name, known));
  }

  return (sections as unknown[]).flatMap((section) => {
    const name = sectionName(section);
    const patch = name !== undefined && Object.hasOwn(patches, name) ? patches[name] : undefined;

    if (patch === undefined || name === undefined) return [section];

    if (removes(patch)) return [];

    return isPlainObject(patch) ? [mergePatch(section, withoutRemove(patch), joinPath(path, name), ctx)] : [section];
  });
}

/** `descriptor` with one format override applied (global patch + section patches). */
export function applyOverride(
  descriptor: Loose,
  override: Loose,
  format: FormatName,
  issues: ValidationError[]
): Loose {
  const ctx: PatchContext = { issues };
  const path = `formats.${format}`;
  const patched: Loose = { ...descriptor };

  if (override.global !== undefined) {
    patched.global = mergePatch(descriptor.global, override.global, `${path}.global`, ctx);
  }

  if (override.sections !== undefined) {
    patched.sections = patchSections(descriptor.sections, override.sections, `${path}.sections`, ctx);
  }

  return patched;
}

// A requested format drops a custom `aspect` and sets the frame. landscape, portrait and square become
// `global.orientation`. Every other format sets `global.aspect` to its ratio and leaves `global.orientation`
// as authored: it names the frame the template's pixels are written for (core/resolution-pixels.ts). With no
// format requested, a custom aspect stays and keeps the frame.
function withFormatOrientation<T>(descriptor: T, format: FormatName, explicit: boolean, authored: FormatName): T {
  const loose = descriptor as Loose;
  const { aspect, ...global } = isPlainObject(loose.global) ? loose.global : ({} as Loose);

  if (aspect !== undefined && !explicit) return descriptor;

  if (isBaseFormat(format)) return { ...loose, global: { ...global, orientation: format } } as T;

  const [width, height] = FORMAT_RATIOS[format];

  return {
    ...loose,
    global: { ...global, orientation: global.orientation ?? authored, aspect: `${width}:${height}` },
  } as T;
}

/**
 * The descriptor as it renders in `requested` (default: its base format). Untouched when it uses no
 * formats and no format is requested; orientation-only when it uses none but one is requested.
 */
export function resolveFormat<T>(descriptor: T, requested?: string): FormatResolution<T> {
  const issues: ValidationError[] = [];
  const format = isFormatName(requested) ? requested : baseFormat(descriptor);

  if (requested !== undefined && !isFormatName(requested)) {
    issues.push(shapeIssue('format', `Unknown format "${requested}"`, `Use one of ${FORMAT_NAMES.join(', ')}.`));
  }

  if (!usesFormats(descriptor)) {
    return {
      descriptor:
        requested === undefined ? descriptor : withFormatOrientation(descriptor, format, true, baseFormat(descriptor)),
      format,
      issues,
    };
  }

  const resolved = resolveWith(descriptor as Loose, format, 'full', issues);
  const authored = baseFormat(descriptor);
  function orient(value: Loose): T {
    return withFormatOrientation(value as T, format, requested !== undefined, authored);
  }

  const out = orient(resolved);

  const rebased = rebase(out, descriptor as Loose, format);

  return { descriptor: rebased ? orient(rebased) : out, format, issues };
}

// The descriptor for `format`, answering each marker and override from the branches `mode` allows.
// A `-tagged` mode: the numbers an explicit branch wrote come back tagged (marker.ts tagLeaves), for provenance only.
function resolveWith(descriptor: Loose, format: FormatName, mode: MarkerMode, issues: ValidationError[]): Loose {
  const { formats, ...authored } = descriptor;
  const base = resolveMarkers(authored, format, '', issues, mode) as Loose;
  const found = overrideFor(formats, format, issues, mode);
  const override = found && mode.endsWith('-tagged') ? (tagLeaves(found) as Loose) : found;
  const merged = override ? applyOverride(base, override, format, issues) : base;

  return resolveMarkers(merged, format, `formats.${format}`, issues, mode) as Loose;
}

// Values that came from a format's own branch or its nearest base format's were written for that frame: when
// the build maps the authored frame into another one (feed, an aspect…), they are rebased first (reframe.ts).
// The rebased descriptor, or undefined when nothing maps (the frame is the authored base frame).
function rebase(out: unknown, source: Loose, format: FormatName): Loose | undefined {
  const global = (out as Loose).global as Loose | undefined;
  const frame = effectiveOrientation(global);
  const authored = authoredOrientation(global);

  if (frame === undefined || (isBaseFormat(frame) && (authored === undefined || authored === frame))) return undefined;

  // Tagged, so a branch that restates the default's number is still told from the default (it is in its own frame).
  return rebaseBranches(
    resolveWith(source, format, 'full-tagged', []),
    resolveWith(source, format, 'exact-tagged', []),
    resolveWith(source, format, 'default', []),
    {
      frame,
      resolution: typeof global?.resolution === 'string' ? global.resolution : undefined,
      authored,
      own: format,
      fallback: FORMAT_FALLBACK[format],
    }
  );
}

/** resolveFormat for a build: a problem fails the build here, naming the field. */
export function resolveBuildFormat<T>(descriptor: T, format?: string): T {
  const { descriptor: resolved, issues } = resolveFormat(descriptor, format);

  if (issues.length > 0) {
    throw new Error(`Formats: ${issues.map((issue) => `${issue.path}: ${issue.message}`).join('; ')}`);
  }

  return resolved;
}
