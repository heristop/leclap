import { declaredFields, declaresFields, resolveFields, type FieldIssue, type ResolvedFields } from '../../core/fields';
import type { ValidationError } from './types';
import { z } from 'zod';
import { FieldsSchema } from '../../schemas/fields.schemas';
import { zodIssueFindings, zodIssues } from './zod-findings';
import type { VariableBudget } from '../../core/partial-budget';

const TOO_LARGE = 'partial_expansion_too_large';

// Validation of a template that declares `global.fields` (core/fields): the descriptor is validated as it
// renders, with every declared field filled in, so a number in a numeric slot passes and a value the slot
// rejects fails AT that slot, re-coded as a field finding. With `values` (a render's own inputs) the
// resolution is strict and a missing or ill-typed value is an error; without, missing values are probed
// (getFieldWarnings reports them) so a template can be validated before anyone fills it in. A probed
// descriptor is only ever checked: `data` is then the descriptor as authored (placeholders kept), so whoever
// renders it fills in the render's own values. With `values`, `data` is the resolved descriptor, its field
// contract consumed.

interface Validated {
  success: boolean;
  data?: unknown;
  errors?: ValidationError[];
}

type Values = Readonly<Record<string, unknown>>;

function issueError(issue: FieldIssue): ValidationError {
  return {
    path: `global.fields.${issue.field}`,
    message: issue.message,
    code: issue.code,
    hint: issue.hint,
    kind: 'judgement',
  };
}

// Findings about the template's shape, not about a value: never the field's doing.
const NON_VALUE_CODES = new Set([
  'unknown_key',
  'unrecognized_keys',
  'zod_error',
  'zod_parse',
  'invalid_zod_error',
  'format_error',
  'custom_validation_error',
  'validation_error',
]);

// `sections[0].options.x`, `template.sections[0]…` and `sections.0.options.x` all name the same slot.
function normalisePath(path: string): string {
  return path.replace(/\[(\d+)\]/g, '.$1').replace(/^template\./, '');
}

function covers(errorPath: string, slot: string): boolean {
  const path = normalisePath(errorPath);

  return path === slot || path.startsWith(`${slot}.`);
}

// The declared field whose placeholder filled the slot an error points at, if any.
function fieldOf(error: ValidationError, resolved: ResolvedFields<unknown>): string | undefined {
  if (NON_VALUE_CODES.has(error.code)) return undefined;

  return resolved.substitutions.find((entry) => covers(error.path, entry.path))?.field;
}

function retag(error: ValidationError, resolved: ResolvedFields<unknown>): ValidationError {
  const field = fieldOf(error, resolved);

  if (field === undefined) return error;

  const missing = !Object.prototype.hasOwnProperty.call(resolved.values, field);

  return {
    path: error.path,
    message: `Field "${field}" does not fit this slot: ${error.message}`,
    code: missing ? 'field_missing_required' : 'field_type_mismatch',
    hint: `Give "${field}" a value this slot accepts, or change the field's type.`,
    kind: 'judgement',
  };
}

const DeclarationSchema = z.object({ global: z.object({ fields: FieldsSchema }) });

/**
 * `global.fields` against the field schema, before any value is coerced through it: a list with no `items`
 * would otherwise throw, and a maxItems past the ceiling let a `repeat` make that many sections.
 */
export function fieldDeclarationErrors(data: unknown): ValidationError[] {
  if (!declaresFields(data)) return [];

  const declaration = { global: { fields: (data as { global: { fields: unknown } }).global.fields } };
  const parsed = DeclarationSchema.safeParse(declaration);

  return parsed.success ? [] : zodIssueFindings(zodIssues(parsed.error), declaration);
}

/**
 * What the render's values do not fit in a declared list or object field. Read before the sections expand:
 * a `repeat` over a list that does not fit would only say the list is empty.
 */
export function structuredFieldErrors(data: unknown, values: Values | undefined): ValidationError[] {
  if (values === undefined || !declaresFields(data)) return [];

  const global = (data as { global?: unknown }).global;
  const structured = new Set(
    declaredFields(global)
      .filter((field) => field.type === 'list' || field.type === 'object')
      .map((field) => field.name)
  );

  if (structured.size === 0) return [];

  return resolveFields({ global: { fields: (global as { fields?: unknown }).fields } }, values)
    .issues.filter((issue) => structured.has(issue.field) && issue.code !== 'field_missing_required')
    .map(issueError);
}

export function validateWithFields<T extends Validated>(
  data: unknown,
  values: Values | undefined,
  validate: (resolved: unknown) => T,
  budget?: VariableBudget
): T {
  if (!declaresFields(data)) return validate(data);

  const strict = values !== undefined;
  const resolved = resolveFields(data, values, { probe: !strict, budget });
  // Past the text budget nothing was filled: the refusal is the finding, with or without values.
  const tooLarge = resolved.issues.find((issue) => issue.code === TOO_LARGE);

  if (tooLarge) return { success: false, errors: [issueError(tooLarge)] } as unknown as T;
  const result = validate(resolved.descriptor);
  const issues = strict ? resolved.issues : [];
  // A field already reported (missing, ill-typed) is not reported again at each slot it left unfilled.
  const reported = new Set(issues.map((issue) => issue.field));
  const slotErrors = (result.errors ?? []).map((error) => retag(error, resolved));
  const errors = [
    ...issues.map(issueError),
    ...slotErrors.filter((error) => !reported.has(fieldOf(error, resolved) ?? '')),
  ];

  const checked = errors.length > 0 ? { ...result, success: false, errors } : result;

  return strict || checked.data === undefined ? checked : { ...checked, data };
}
