// Responsive values: any descriptor value may be written `{ "$format": { "landscape": v, "portrait": v,
// "square": v, "feed": v, "classic": v, "cinema": v, "tall": v, "default": v } }` and resolves to the value of
// the rendering format, else of its nearest base format (feed and tall to portrait, classic and cinema to
// landscape; a custom ratio to the nearest of the three), else `default`. The
// marker is a single reserved key, so it never collides with an object-valued field: an object is a marker
// only when `$format` is its one key. Resolution is recursive (a chosen value may hold markers itself).

import { FORMAT_FALLBACK, NAMED_FORMATS, type NamedFormat } from '../aspect';
import type { ValidationError } from '../../services/validation/types';

export type FormatName = NamedFormat;

export const FORMAT_MARKER = '$format';

/** Every output format, in the order findings and multi-format renders list them. */
export const FORMAT_NAMES: readonly FormatName[] = NAMED_FORMATS;

const MARKER_KEYS: readonly string[] = [...FORMAT_NAMES, 'default'];

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function isFormatName(value: unknown): value is FormatName {
  return typeof value === 'string' && (FORMAT_NAMES as readonly string[]).includes(value);
}

/** `parent.key` / `parent[index]`, matching the validator's own path spelling. */
export function joinPath(parent: string, key: string | number): string {
  if (typeof key === 'number') return `${parent}[${key}]`;

  return parent ? `${parent}.${key}` : key;
}

function hasMarkerKey(value: unknown): value is Record<string, unknown> {
  return isPlainObject(value) && Object.hasOwn(value, FORMAT_MARKER);
}

/** Every format a marker anywhere in `value` names explicitly (`default` excluded). */
export function markerFormats(value: unknown, found = new Set<FormatName>()): Set<FormatName> {
  if (Array.isArray(value)) {
    for (const item of value) markerFormats(item, found);

    return found;
  }

  if (!isPlainObject(value)) return found;

  const spec = hasMarkerKey(value) ? value[FORMAT_MARKER] : undefined;

  if (isPlainObject(spec)) {
    for (const key of Object.keys(spec)) if (isFormatName(key)) found.add(key);
  }

  for (const child of Object.values(value)) markerFormats(child, found);

  return found;
}

/** Whether any `$format` marker appears anywhere in `value`. */
export function containsMarker(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsMarker);

  if (!isPlainObject(value)) return false;

  return hasMarkerKey(value) || Object.values(value).some(containsMarker);
}

// Provenance of a value. Comparing a resolved value to the default's cannot tell a branch that restates the
// default's number (`{ default: 640, feed: 640 }`) from the default itself, so one extra resolution tags the
// numbers and number-leading strings (positions: "640", "640+10*t", "100:200") that an explicit branch wrote
// (marker branches, overrides): reframe.ts reads the tag, then strips it. Nothing else reads a tagged tree.
const TAG = '\u0001';
const POSITION_LIKE = /^[\s(+\-.]*\d/;

/** `value` with every number and position-like string tagged as written by a format branch. */
export function tagLeaves(value: unknown): unknown {
  if (typeof value === 'number') return `${TAG}n${value}`;

  if (typeof value === 'string') return value.startsWith(TAG) || !POSITION_LIKE.test(value) ? value : `${TAG}s${value}`;

  if (Array.isArray(value)) return value.map(tagLeaves);

  if (!isPlainObject(value)) return value;

  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, tagLeaves(child)]));
}

/** `value` with every tag from {@link tagLeaves} removed, the leaves as they were written. */
export function untagLeaves<T>(value: T): T {
  if (typeof value === 'string') {
    if (!value.startsWith(TAG)) return value;

    return (value[1] === 'n' ? Number(value.slice(2)) : value.slice(2)) as T;
  }

  if (Array.isArray(value)) return value.map(untagLeaves) as T;

  if (!isPlainObject(value)) return value;

  return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, untagLeaves(child)])) as T;
}

function markerIssue(path: string, message: string, code: string, hint: string): ValidationError {
  return { path, message, code, hint, kind: 'judgement' };
}

/**
 * Which branches of a marker may answer: `full` (the format's own, else its nearest base format's, else `default`),
 * `exact` (the format's own, else `default`) or `default`. The narrower two only tell where a value came from.
 */
export type MarkerMode = 'full' | 'exact' | 'default' | 'full-tagged' | 'exact-tagged';

/** The answering branches of a mode, without the tagging of the `-tagged` ones. */
export function untaggedMode(mode: MarkerMode): 'full' | 'exact' | 'default' {
  return mode.replace('-tagged', '') as 'full' | 'exact' | 'default';
}

function tagBranch(value: unknown, mode: MarkerMode): unknown {
  return mode.endsWith('-tagged') ? tagLeaves(value) : value;
}

function branchKeys(format: FormatName, mode: MarkerMode): FormatName[] {
  const answering = untaggedMode(mode);

  if (answering === 'default') return [];

  return answering === 'exact' ? [format] : [format, FORMAT_FALLBACK[format]];
}

function chooseValue(
  marker: Record<string, unknown>,
  format: FormatName,
  path: string,
  issues: ValidationError[],
  mode: MarkerMode
): unknown {
  const markerPath = joinPath(path, FORMAT_MARKER);
  const spec = marker[FORMAT_MARKER];

  if (Object.keys(marker).length > 1) {
    issues.push(
      markerIssue(
        path,
        'A "$format" marker must be the only key of its object',
        'format_marker_mixed',
        'Move the other keys inside each format value.'
      )
    );
  }

  if (!isPlainObject(spec)) {
    issues.push(
      markerIssue(
        markerPath,
        `"$format" expects { ${FORMAT_NAMES.map((name) => `${name}?`).join(', ')}, default? }`,
        'format_marker_invalid',
        'Write { "$format": { "landscape": …, "portrait": … } }.'
      )
    );

    return undefined;
  }

  for (const key of Object.keys(spec).filter((name) => !MARKER_KEYS.includes(name))) {
    issues.push(
      markerIssue(
        joinPath(markerPath, key),
        `Unknown format "${key}" in a "$format" marker`,
        'format_marker_invalid',
        `Use one of ${MARKER_KEYS.join(', ')}.`
      )
    );
  }

  const key = branchKeys(format, mode).find((name) => Object.hasOwn(spec, name));
  const written = key === undefined ? undefined : spec[key];
  const chosen = key === undefined ? spec.default : tagBranch(written, mode);

  if (chosen === undefined) {
    issues.push(
      markerIssue(
        markerPath,
        `No value for the ${format} format and no default`,
        'format_value_missing',
        `Add "${format}" or "default" to the marker.`
      )
    );
  }

  return chosen;
}

/**
 * `value` with every `$format` marker replaced by the value for `format`, recursively. Problems (no value
 * for the format, a mixed or malformed marker) are appended to `issues`, the field left undefined.
 */
export function resolveMarkers(
  value: unknown,
  format: FormatName,
  path: string,
  issues: ValidationError[],
  mode: MarkerMode = 'full'
): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => resolveMarkers(item, format, joinPath(path, index), issues, mode));
  }

  if (!isPlainObject(value)) return value;

  if (hasMarkerKey(value)) {
    return resolveMarkers(chooseValue(value, format, path, issues, mode), format, path, issues, mode);
  }

  const entries = Object.entries(value).map(([key, child]) => [
    key,
    resolveMarkers(child, format, joinPath(path, key), issues, mode),
  ]);

  // A marker with no value for this format leaves its field unset rather than `undefined`.
  return Object.fromEntries(entries.filter(([, child]) => child !== undefined));
}
