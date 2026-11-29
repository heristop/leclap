import type { TemplateField } from '../../schemas/fields.schemas';
import type { FieldIssueKind } from './coerce';
import { nearestKey, specAtPath } from './structured';
import { isRawFilterValue } from './filter-values';
import { STRUCTURE_CODE, STRUCTURE_HINT, type ContentRefusal } from '../partial-variable-guards';
import type { PartialError } from '../partial-error';

// The issues the typed field resolution (resolve.ts) reports.

type Path = ReadonlyArray<string | number>;

function headOf(ref: string): string {
  return ref.split('.')[0];
}

export type FieldIssueCode =
  | FieldIssueKind
  | 'field_missing_required'
  | 'field_structured_in_text'
  | 'partial_expansion_too_large'
  | typeof STRUCTURE_CODE;

export interface FieldIssue {
  field: string;
  code: FieldIssueCode;
  message: string;
  hint: string;
  /** Where inside a list or object value the issue is (`viewports[0].trim`). */
  path?: string;
  /** The nearest declared key, for an unknown key of an object value. */
  suggestion?: string;
}

export function missingIssue(field: TemplateField): FieldIssue {
  const why = field.required ? 'is required' : `has no default (a ${field.type} field cannot be left empty)`;

  return {
    field: field.name,
    code: 'field_missing_required',
    message: `Field "${field.name}" ${why} and no value was given`,
    hint: `Give "${field.name}" a default, or pass a value (leclap render --set ${field.name}=…, MCP fields).`,
  };
}

export function mismatchIssue(
  field: TemplateField,
  failure: { reason: string; path?: string; code?: FieldIssueKind; suggestion?: string },
  fromDefault: boolean
): FieldIssue {
  const source = fromDefault ? 'default' : 'value';
  const { reason, path, suggestion } = failure;

  return {
    field: field.name,
    code: failure.code ?? 'field_type_mismatch',
    ...(path === undefined ? {} : { path }),
    ...(suggestion === undefined ? {} : { suggestion }),
    message: `Field "${field.name}" (${field.type}): the ${source} does not fit — ${reason}`,
    hint: fromDefault
      ? `Change the default of "${field.name}" to a valid ${field.type}.`
      : `Pass a valid ${field.type}.`,
  };
}

export function unsafeIssue(field: TemplateField, path: Path): FieldIssue {
  return {
    field: field.name,
    code: 'field_type_mismatch',
    message: `Field "${field.name}" (${field.type}): its value cannot go into the raw filter value ${path.join('.')} — it carries filtergraph separators (, ; : ' [ ] = \\)`,
    hint: `Pass a plain value for "${field.name}", or place the field in a text slot (filters[].values.text, titleCard, reveal).`,
  };
}

export function structureIssue(field: TemplateField): FieldIssue {
  return {
    field: field.name,
    code: STRUCTURE_CODE,
    message: `Field "${field.name}" would be a partial ref or a section: content never supplies structure`,
    hint: STRUCTURE_HINT,
  };
}

export function styleIssue(field: TemplateField, path: Path, where: string, what: string): FieldIssue {
  return {
    field: field.name,
    code: 'field_type_mismatch',
    message: `Field "${field.name}" (${field.type}): its value cannot go into ${where} at ${path.join('.')} — it contains ${what}`,
    hint: `Pass plain text, a colour, a number or a font name for "${field.name}".`,
  };
}

// A field value is copy or a setting: the sink table every content fill shares (core/partial-variable-guards.ts).
export function issueOf(refusal: ContentRefusal, field: TemplateField, path: Path): FieldIssue {
  if (refusal.structure) return structureIssue(field);

  return isRawFilterValue(path) ? unsafeIssue(field, path) : styleIssue(field, path, refusal.where, refusal.what);
}

export function structuredInTextIssue(ref: string): FieldIssue {
  return {
    field: headOf(ref),
    code: 'field_structured_in_text',
    message: `Field "${ref}" is a list or an object: it cannot be written inside text`,
    hint: `Reference one of its values (\`{{ ${ref}.<key> }}\`) or use the placeholder alone as a whole string.`,
  };
}

// Past the text budget the fill stops: the descriptor is not built, the refusal is an issue of the field.
export function budgetIssue({ path, message, code, hint }: PartialError): FieldIssue {
  return { field: path, code: 'partial_expansion_too_large', message: `${message} (${code})`, hint: hint ?? '' };
}

/** A dotted reference to a key the field does not declare (`{{ intro.headlin }}`), with the nearest declared one. */
export function unknownPathIssue(ref: string, field: TemplateField | undefined): FieldIssue {
  const [head, ...rest] = ref.split('.');
  const parent = field && specAtPath(field, rest.slice(0, -1));
  const keys = parent?.type === 'object' ? Object.keys(parent.properties ?? {}) : [];
  const suggestion = nearestKey(rest.at(-1) ?? '', keys);

  return {
    field: head,
    code: 'field_unknown_key',
    path: ref,
    ...(suggestion === undefined ? {} : { suggestion }),
    message: `Field "${head}" declares nothing at "${ref}"`,
    hint: suggestion === undefined ? `Use a path "${head}" declares.` : `Did you mean "${suggestion}"?`,
  };
}

/** A dotted reference whose path the value does not reach (an index past the end, a property left out). */
export function missingPathIssue(ref: string): FieldIssue {
  return {
    field: headOf(ref),
    code: 'field_missing_required',
    path: ref,
    message: `Field "${ref}" has no value to write here`,
    hint: `Give "${ref}" a value in the content, or use a path the value has.`,
  };
}
