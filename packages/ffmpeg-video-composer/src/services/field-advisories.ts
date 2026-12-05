import { declaredFields, declaresFields, resolveFields } from '../core/fields';
import { gateHeads } from '../core/section-when';
import { specAtPath } from '../core/fields/structured';
import { unknownPathIssue } from '../core/fields/field-issues';
import type { TemplateField } from '../schemas/fields.schemas';
import { referenceFinding } from './validation/reference-finding';
import type { ValidationError } from './validation/types';

// Advisories of the typed field contract (core/fields), on the template as authored. Opt-in: only a template
// that declares `global.fields` is checked, so one without keeps the plain undefined_variable advisory.
//   field_undefined         a {{ x }} that names no field, variable, form field, partial variable nor repeat item
//   field_unknown_key       a {{ x.key }} into a declared field that declares no such key
//   field_unused            a declared field nothing references (a form field of that name counts)
//   field_type_mismatch     a default (or a provided value) that does not fit the field's type
//   field_missing_required  a required field, or a non-text one, with neither a value nor a default

type Bag = Record<string, unknown>;

interface Scan {
  /** Every placeholder: its name, its dotted reference and where it sits (`sections[0].filters[0].values.text.en`). */
  references: Array<{ name: string; ref: string; path: string; token: string }>;
  /** Names a placeholder may legitimately use besides the declared fields. */
  known: Set<string>;
  /** Form field names (each one binds the declared field of the same name). */
  formFields: Set<string>;
  /** `repeat.over` lists: they use the field, but a placeholder naming one still needs it declared. */
  repeated: Set<string>;
  /** Head names read by a `$when` (a section, partial ref, element or animation): the gate uses the field. */
  gated: Set<string>;
}

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectNames(node: Bag, scan: Scan): void {
  if (isBag(node.variables)) {
    for (const key of Object.keys(node.variables)) scan.known.add(key);
  }

  const options = isBag(node.options) ? node.options : undefined;

  if (node.type !== 'form' || !Array.isArray(options?.fields)) return;

  for (const field of options.fields) {
    if (isBag(field) && typeof field.name === 'string') scan.formFields.add(field.name);
  }
}

function collectRepeat(node: Bag, scan: Scan): void {
  if (!isBag(node.repeat)) return;

  if (typeof node.repeat.over === 'string') scan.repeated.add(node.repeat.over);

  scan.known.add(typeof node.repeat.as === 'string' ? node.repeat.as : 'item');
}

// Placeholders the engine fills itself in a fade filter (FilterManager writes them for `fadein`/`fadeout`,
// FormatterManager replaces them), so a template may write them in a raw `fade` too: only in these exact spellings,
// the ones FormatterManager replaces.
const ENGINE_PLACEHOLDERS = new Set(['{{ transitionDuration }}', '{{ transitionStartTime }}']);

const REFERENCE = /\{\{\s*(\w+(?:\.\w+)*)\s*\}\}/g;

function childPath(path: string, key: string | number): string {
  if (typeof key === 'number') return `${path}[${key}]`;

  return path ? `${path}.${key}` : key;
}

function walk(node: unknown, path: string, scan: Scan): void {
  if (typeof node === 'string') {
    for (const [token, ref] of node.matchAll(REFERENCE)) {
      scan.references.push({ name: ref.split('.')[0], ref, path, token });
    }

    return;
  }

  if (Array.isArray(node)) {
    for (const [index, item] of node.entries()) walk(item, childPath(path, index), scan);

    return;
  }

  if (!isBag(node)) return;

  collectNames(node, scan);
  collectRepeat(node, scan);

  for (const head of gateHeads(node.$when)) scan.gated.add(head);

  for (const [key, value] of Object.entries(node)) {
    if (path === 'global' && key === 'fields') continue;

    walk(value, childPath(path, key), scan);
  }
}

function scanTemplate(template: unknown): Scan {
  const scan: Scan = { references: [], known: new Set(), formFields: new Set(), repeated: new Set(), gated: new Set() };

  walk(template, '', scan);

  return scan;
}

function undefinedFindings(scan: Scan, declared: Set<string>): ValidationError[] {
  const known = new Set([...declared, ...scan.known, ...scan.formFields]);

  // A dotted reference whose head nothing declares belongs to another pass (a scope, the project, the poster).
  return scan.references
    .filter((reference) => !reference.ref.includes('.') && !known.has(reference.name))
    .filter((reference) => !ENGINE_PLACEHOLDERS.has(reference.token))
    .map((reference) =>
      referenceFinding(reference.path, `{{ ${reference.name} }} names no declared field`, 'field_undefined', {
        name: reference.name,
        known: [...known],
        fix: `declare "${reference.name}" in global.fields`,
      })
    );
}

// A dotted reference into a declared field that declares nothing at that path (`{{ intro.headlin }}`).
function unknownKeyFindings(scan: Scan, declared: ReadonlyMap<string, TemplateField>): ValidationError[] {
  return scan.references.flatMap((reference): ValidationError[] => {
    const field = declared.get(reference.name);
    const [, ...rest] = reference.ref.split('.');

    if (field === undefined || rest.length === 0 || specAtPath(field, rest) !== undefined) return [];

    const { message, hint, suggestion } = unknownPathIssue(reference.ref, field);

    return [
      {
        path: reference.path,
        code: 'field_unknown_key',
        message,
        hint,
        ...(suggestion && { suggestion }),
        kind: 'judgement',
      },
    ];
  });
}

// Every render value merges into every scope, so `{{ <scope>.<field> }}` uses the field too.
function scopeUses(scan: Scan, scopes: ReadonlySet<string>): string[] {
  return scan.references.flatMap(({ name, ref }) => (scopes.has(name) && ref.includes('.') ? [ref.split('.')[1]] : []));
}

function unusedFindings(scan: Scan, declared: string[], scopes: ReadonlySet<string>): ValidationError[] {
  const used = new Set([
    ...scan.references.map((reference) => reference.name),
    ...scopeUses(scan, scopes),
    ...scan.formFields,
    ...scan.repeated,
    ...scan.gated,
  ]);

  return declared
    .filter((name) => !used.has(name))
    .map((name) => ({
      path: `global.fields.${name}`,
      code: 'field_unused',
      message: `Field "${name}" is declared but never referenced`,
      hint: `Reference it as {{ ${name} }} or remove it from global.fields.`,
      kind: 'judgement' as const,
    }));
}

function valueFindings(template: unknown, values: Readonly<Record<string, unknown>> | undefined): ValidationError[] {
  return resolveFields(template, values, { probe: true }).issues.map((issue) => ({
    path: `global.fields.${issue.field}`,
    code: issue.code,
    message: issue.message,
    hint: issue.hint,
    kind: 'judgement' as const,
  }));
}

export function fieldAdvisories(template: unknown, values?: Readonly<Record<string, unknown>>): ValidationError[] {
  if (!declaresFields(template)) return [];

  const fields = declaredFields((template as { global?: unknown }).global);
  const declared = fields.map((field) => field.name);
  const scan = scanTemplate(template);

  return [
    ...undefinedFindings(scan, new Set(declared)),
    ...unknownKeyFindings(scan, new Map(fields.map((field) => [field.name, field]))),
    ...unusedFindings(scan, declared, new Set(Object.keys(scopeBlocksOf(template)))),
    ...valueFindings(template, values),
  ];
}

function scopeBlocksOf(template: unknown): Bag {
  const global = isBag(template) ? template.global : undefined;

  return isBag(global) && isBag(global.scopes) ? global.scopes : {};
}

export { declaresFields };

// The template as the advisories should read it: declared fields filled with their defaults (or a stand-in
// of their type), so a `{{ HOLD }}` duration is timed as the number it renders as. Same paths as authored.
export function withFieldDefaults<T>(template: T): T {
  return resolveFields(template, undefined, { probe: true }).descriptor;
}
