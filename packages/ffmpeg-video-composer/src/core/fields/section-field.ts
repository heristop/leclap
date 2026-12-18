import { SectionSchema } from '../../schemas/section.schemas';
import type { Coerced, FieldValue } from './coerce';

// The value of a `section` field: one template section the content gives, which the template places only where
// it opens a `{ "$section": "<path>" }` slot (core/repeat.ts). Content never supplies structure, so the value is
// a plain section: no partial, no nested sections, no repeat, no gate (`$when`, `$first`), no placeholder a later
// pass would fill, and no remote url (the content reads local files, which the host checks and binds). What is
// left is judged by the section schema, at its path inside the value (`sections[0].section.options.duration`).

type Bag = Record<string, unknown>;
type Path = ReadonlyArray<string | number>;

const STRUCTURE_KEYS = ['sections', 'repeat', 'ref', 'variables', 'partials'];
const REMOTE = /^(?:[a-z][\da-z+.-]*:\/\/|data:)/i;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function step(at: string, key: string | number): string {
  if (typeof key === 'number') return `${at}[${key}]`;

  return at === '' ? key : `${at}.${key}`;
}

function joined(path: string, inner: Path): string {
  return inner.reduce<string>(step, path);
}

function fail(path: string, inner: Path, reason: string): Coerced {
  const at = joined(path, inner);

  return { ok: false, reason: at === '' ? reason : `${at}: ${reason}`, path: at };
}

function indexed(list: unknown[]): Array<readonly [number, unknown]> {
  return list.map((item, index) => [index, item] as const);
}

// The first thing in the value content may not write, or null.
function refusal(value: unknown, inner: Path, path: string): Coerced | null {
  if (typeof value === 'string') return stringRefusal(value, inner, path);

  if (Array.isArray(value)) return firstRefusal(indexed(value), inner, path);

  if (!isBag(value)) return null;

  const gate = Object.keys(value).find((key) => key.startsWith('$'));

  if (gate !== undefined) return fail(path, inner, `${gate} is the template's: content gives no gate`);

  return firstRefusal(Object.entries(value), inner, path);
}

function stringRefusal(value: string, inner: Path, path: string): Coerced | null {
  if (value.includes('{{')) return fail(path, inner, 'carries a placeholder: the content gives values, never {{ }}');

  if (REMOTE.test(value)) return fail(path, inner, 'names a remote resource: the content reads local files only');

  return null;
}

function firstRefusal(entries: ReadonlyArray<readonly [string | number, unknown]>, inner: Path, path: string) {
  for (const [key, item] of entries) {
    const found = refusal(item, [...inner, key], path);

    if (found) return found;
  }

  return null;
}

function structureRefusal(raw: Bag, path: string): Coerced | null {
  if (raw.type === 'partial') return fail(path, ['type'], "a partial is the template's: give a plain section");

  const key = STRUCTURE_KEYS.find((candidate) => Object.hasOwn(raw, candidate));

  return key === undefined ? null : fail(path, [key], `${key} is the template's: give a plain section`);
}

/** A section field's value: a plain section, as given, or why it may not be placed. */
export function coerceSection(raw: unknown, path: string): Coerced {
  if (!isBag(raw)) return fail(path, [], 'expected a section (an object with a type)');

  const refused = structureRefusal(raw, path) ?? refusal(raw, [], path);

  if (refused) return refused;

  const parsed = SectionSchema.safeParse(raw);
  const issue = parsed.error?.issues[0];

  if (issue) return fail(path, issue.path as Path, issue.message);

  return { ok: true, value: structuredClone(raw) as FieldValue };
}
