import type { FieldInput } from '../types';
import {
  DEFAULT_MAX_ITEMS,
  MAX_ITEMS_LIMIT,
  type FieldSpec,
  type ScalarFieldType,
  type TemplateField,
} from '../../schemas/fields.schemas';
import { coerceScalar, type Coerced, type FieldCoercers, type FieldValue } from './coerce';
import { coerceSection } from './section-field';

// List and object fields: a value recursed into `items` / `properties`, each leaf coerced by its scalar type (a
// `section` leaf by core/fields/section-field.ts).
// Pure, so the repeat expansion can ask for the coerced values without resolving a whole descriptor.

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function owns(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

type ScalarField = TemplateField & { type: ScalarFieldType };

function isStructured(spec: FieldSpec): boolean {
  return spec.type === 'list' || spec.type === 'object' || spec.type === 'section';
}

function fail(
  reason: string,
  path: string,
  extra: { code?: 'field_list_too_long' | 'field_unknown_key' } = {}
): Coerced {
  return { ok: false, reason: path === '' ? reason : `${path}: ${reason}`, path, ...extra };
}

function distance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);

  for (let i = 1; i <= a.length; i++) {
    const row = [i];

    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }

    previous = row;
  }

  return previous[b.length];
}

// The declared key closest to `key`, when it is close enough to be a typo.
export function nearestKey(key: string, declared: string[]): string | undefined {
  const limit = Math.max(2, Math.floor(key.length / 3));

  return declared
    .map((candidate) => ({ candidate, cost: distance(key.toLowerCase(), candidate.toLowerCase()) }))
    .filter((entry) => entry.cost <= limit)
    .sort((a, b) => a.cost - b.cost)
    .at(0)?.candidate;
}

// Declarations are checked against the field schema by validation; a build or a lint that skips it still gets a
// failure here, never a TypeError, for a list with no `items` or a property that is no spec.
function coerceAt(spec: FieldSpec, raw: unknown, path: string, coercers: FieldCoercers | undefined): Coerced {
  if (!isBag(spec)) return fail('has no field declaration', path);

  if (spec.type === 'list') return coerceList(spec, raw, path, coercers);

  if (spec.type === 'object') return coerceObject(spec, raw, path, coercers);

  if (spec.type === 'section') return coerceSection(raw, path);

  const coerced = coerceScalar({ name: path, ...spec } as ScalarField, raw, coercers);

  return coerced.ok ? coerced : fail(coerced.reason, path);
}

function coerceList(spec: FieldSpec, raw: unknown, path: string, coercers: FieldCoercers | undefined): Coerced {
  if (!isBag(spec.items)) return fail('declares no items', path);

  if (!Array.isArray(raw)) return fail('expected a list', path);

  // The schema's ceiling holds even for a declaration that never went through it.
  const max = Math.min(spec.maxItems ?? DEFAULT_MAX_ITEMS, MAX_ITEMS_LIMIT);

  if (raw.length > max) {
    return fail(`${raw.length} items, more than maxItems ${max}`, path, { code: 'field_list_too_long' });
  }

  if (spec.minItems !== undefined && raw.length < spec.minItems) {
    return fail(`${raw.length} items, fewer than minItems ${spec.minItems}`, path);
  }

  const items: FieldValue[] = [];

  for (const [index, item] of raw.entries()) {
    const coerced = coerceAt(spec.items, item, `${path}[${index}]`, coercers);

    if (!coerced.ok) return coerced;

    items.push(coerced.value);
  }

  return { ok: true, value: items };
}

// The object's own description follows, when it has one: it is where a template says what the object holds
// and where a value people expect in it lives instead.
function unknownKeyFailure(key: string, spec: FieldSpec, at: string): Coerced {
  const declared = Object.keys(spec.properties ?? {});
  const suggestion = nearestKey(key, declared);
  const hint = suggestion === undefined ? `declared keys: ${declared.join(', ')}` : `did you mean "${suggestion}"?`;
  const about = spec.description === undefined ? '' : `. ${spec.description}`;

  return { ok: false, reason: `${at}: unknown key (${hint})${about}`, path: at, code: 'field_unknown_key', suggestion };
}

// A property's given value, else its default; blank text counts as not given (as for a top-level field).
function propertyValue(property: FieldSpec, given: unknown): unknown {
  return given === undefined || (typeof given === 'string' && given.trim() === '') ? property.default : given;
}

// One declared property of an object value: null when it is absent and optional (left out of the result).
function coerceProperty(
  key: string,
  property: FieldSpec,
  raw: Bag,
  at: string,
  coercers?: FieldCoercers
): Coerced | null {
  const value = propertyValue(property, owns(raw, key) ? raw[key] : undefined);

  if (value === undefined) return property.required ? fail('is required', at) : null;

  return coerceAt(property, value, at, coercers);
}

function coerceObject(spec: FieldSpec, raw: unknown, path: string, coercers: FieldCoercers | undefined): Coerced {
  const properties = spec.properties ?? {};
  const prefix = path === '' ? '' : `${path}.`;

  if (!isBag(raw)) return fail('expected an object', path);

  const unknown = Object.keys(raw).find((key) => !owns(properties, key));

  if (unknown !== undefined) return unknownKeyFailure(unknown, spec, `${prefix}${unknown}`);

  const entries: Array<[string, FieldValue]> = [];

  for (const [key, property] of Object.entries(properties)) {
    const coerced = coerceProperty(key, property, raw, `${prefix}${key}`, coercers);

    if (coerced === null) continue;

    if (!coerced.ok) return coerced;

    entries.push([key, coerced.value]);
  }

  return { ok: true, value: Object.fromEntries(entries) };
}

/** A list or object field's value, every item and property coerced by its declared type. */
export function coerceStructured(field: TemplateField, raw: unknown, coercers?: FieldCoercers): Coerced {
  return coerceAt(field, raw, field.name, coercers);
}

/** Any field's value: a list or object recursed into, a scalar by its type's coercer. */
export function coerceFieldValue(field: TemplateField, raw: unknown, coercers: FieldCoercers = {}): Coerced {
  if (isStructured(field)) return coerceStructured(field, raw, coercers);

  return coerceScalar(field as ScalarField, raw, coercers);
}

/** A render's inputs as the text a `{{ placeholder }}` takes: scalars as written, lists and objects left out. */
export function textInputs(inputs: Record<string, FieldInput> | undefined): Record<string, string> | undefined {
  if (!inputs) return undefined;

  return Object.fromEntries(
    Object.entries(inputs).flatMap(([name, value]) => (typeof value === 'object' ? [] : [[name, String(value)]]))
  );
}

const INDEX = /^\d+$/;

function child(holder: FieldValue | undefined, key: string): FieldValue | undefined {
  if (Array.isArray(holder)) return INDEX.test(key) ? holder[Number(key)] : undefined;

  // A null inside an unvalidated value (a `project` entry) holds nothing, like a missing key.
  return isBag(holder) && owns(holder, key) ? holder[key] : undefined;
}

/** The value at a dotted path (`intro.headline`, `viewports.0.name`), or undefined when nothing is there. */
export function valueAtPath(values: Record<string, FieldValue>, path: string): FieldValue | undefined {
  const [head, ...rest] = path.split('.');

  return rest.reduce<FieldValue | undefined>((holder, key) => child(holder, key), child(values, head));
}

function childSpec(spec: FieldSpec | undefined, key: string): FieldSpec | undefined {
  if (spec?.type === 'list') return INDEX.test(key) ? spec.items : undefined;

  return spec?.type === 'object' && spec.properties && owns(spec.properties, key) ? spec.properties[key] : undefined;
}

/** The spec of the value a dotted path reaches inside a field (`viewports` + `0.trim` → the `trim` spec). */
export function specAtPath(field: FieldSpec, segments: string[]): FieldSpec | undefined {
  return segments.reduce<FieldSpec | undefined>((spec, key) => childSpec(spec, key), field);
}
