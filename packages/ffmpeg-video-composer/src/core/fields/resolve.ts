import type { TemplateField } from '../../schemas/fields.schemas';
import { probeValue, type FieldCoercers, type FieldValue } from './coerce';
import { coerceFieldValue, specAtPath, valueAtPath } from './structured';
import { declaredFields, declaresFields, hasEmptyValue } from './declared';
import { settleSlotTypes, type SlotCandidate } from './slot-types';
import { isRawFilterValue } from './filter-values';
import {
  assemblesStructure,
  contentRefusal,
  isStylesSink,
  markupText,
  placedContent,
  slotsOf,
  writtenPieces,
  type HtmlSlot,
} from '../partial-variable-guards';
import { charged, spendPlaced, spendText, spendVisit, withinBudget, type VariableBudget } from '../partial-budget';
import { requestBudget } from '../request-budget';
import { PartialError } from '../partial-error';
import {
  budgetIssue,
  issueOf,
  mismatchIssue,
  missingIssue,
  missingPathIssue,
  structuredInTextIssue,
  structureIssue,
  styleIssue,
  unknownPathIssue,
  unsafeIssue,
  type FieldIssue,
} from './field-issues';

export type { FieldIssue, FieldIssueCode } from './field-issues';

// Typed field resolution: each declared field's value (provided, else its default) is coerced by its type,
// then every `{{ name }}` of a declared field is filled across the descriptor. A placeholder that is the
// whole string takes the typed value (a number lands in a numeric slot as a number); one inside a longer
// string is interpolated as text through `encode`. Placeholders of undeclared names (variables, form fields
// without a declaration, partial variables) are left for the later passes. A whole-string placeholder whose
// slot only takes the other form (a number in a text slot) gets that form (slot-types.ts). Substituted text is
// never re-scanned, and the resolved descriptor no longer carries `global.fields` (the contract is consumed),
// so resolving a resolved descriptor is a no-op. A field value with filtergraph separators is refused in a raw
// filter value (`filters[].values.fontsize`); text belongs in text slots.
//
// Strict (default): a value that fails its type, or a required one that is missing, is an issue and its
// placeholders stay. Probe (`probe: true`, validation without values): such a field gets a stand-in of its
// type instead, so the rest of the template can still be validated; the issue is still reported.

/** One placeholder of a declared field, at a dotted path (`sections.0.options.duration`). */
export interface FieldSubstitution {
  path: string;
  field: string;
  /** The placeholder was the whole string, so the slot received the typed value. */
  whole: boolean;
}

export interface ResolveFieldsOptions {
  probe?: boolean;
  coercers?: FieldCoercers;
  /** How a value is written into a longer string (default String). */
  encode?: (value: FieldValue, field: TemplateField) => string;
  /**
   * The text budget of the render or validation (core/partial-budget.ts), shared with the expansion before it;
   * default: one for this call. Past it the fill stops with a `partial_expansion_too_large` issue.
   */
  budget?: VariableBudget;
}

export interface ResolvedFields<T> {
  descriptor: T;
  values: Record<string, FieldValue>;
  substitutions: FieldSubstitution[];
  issues: FieldIssue[];
}

type Provided = Readonly<Record<string, unknown>> | undefined;
type Path = ReadonlyArray<string | number>;

function owns(record: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

// `{{ name }}`, or a dotted reference into a list / object field (`{{ intro.headline }}`, `{{ viewports.0.trim }}`).
const REFERENCE = String.raw`\w+(?:\.\w+)*`;
const PLACEHOLDER = new RegExp(String.raw`\{\{\s*(${REFERENCE})\s*\}\}`, 'g');
const HAS_PLACEHOLDER = new RegExp(PLACEHOLDER.source);
const WHOLE_PLACEHOLDER = new RegExp(String.raw`^\{\{\s*(${REFERENCE})\s*\}\}$`);

// A value counts as given unless it is missing or blank (whitespace-only text is empty, as in the web form).
function isBlank(raw: unknown): boolean {
  return raw === undefined || (typeof raw === 'string' && raw.trim() === '');
}

function providedValue(field: TemplateField, provided: Provided): { raw: unknown; fromDefault: boolean } {
  const raw = provided && owns(provided, field.name) ? provided[field.name] : undefined;

  return isBlank(raw) ? { raw: field.default, fromDefault: true } : { raw, fromDefault: false };
}

interface FieldOutcome {
  value?: FieldValue;
  issue?: FieldIssue;
}

function fallback(field: TemplateField, issue: FieldIssue, probe: boolean): FieldOutcome {
  const stand = probe ? probeValue(field) : null;

  return stand === null ? { issue } : { value: stand, issue };
}

function fieldOutcome(field: TemplateField, provided: Provided, options: ResolveFieldsOptions): FieldOutcome {
  const { raw, fromDefault } = providedValue(field, provided);
  const probe = options.probe ?? false;

  if (raw === undefined) {
    if (!field.required && hasEmptyValue(field)) return { value: '' };

    return fallback(field, missingIssue(field), probe);
  }

  const coerced = coerceFieldValue(field, raw, options.coercers);

  if (coerced.ok) return { value: coerced.value };

  return fallback(field, mismatchIssue(field, coerced, fromDefault), probe);
}

interface Walk {
  declared: ReadonlyMap<string, TemplateField>;
  values: Readonly<Record<string, FieldValue>>;
  encode: (value: FieldValue, field: TemplateField) => string;
  substitutions: FieldSubstitution[];
  candidates: SlotCandidate[];
  /** One issue per field and code: a value that cannot go where a placeholder asks it to. */
  unsafe: Map<string, FieldIssue>;
  budget: VariableBudget;
  /** Validating without values: a path with no value keeps its placeholder. */
  probe: boolean;
}

const NUMERIC_TEXT = /^[+-]?(?:\d+\.?\d*|\.\d+)$/;

function headOf(ref: string): string {
  return ref.split('.')[0];
}

// The declared field a reference reaches: the field itself for `name`, the nested spec for `name.key.0.key`.
function referencedField(ref: string, walk: Walk): TemplateField | undefined {
  const [head, ...rest] = ref.split('.');
  const field = walk.declared.get(head);
  const spec = field && specAtPath(field, rest);

  return spec && { ...spec, name: ref };
}

function isStructured(value: FieldValue): value is FieldValue[] | { [key: string]: FieldValue } {
  return typeof value === 'object';
}

// The value a placeholder writes at `path`, or null to leave the placeholder (no value, or unsafe there).
function slotValue(ref: string, path: Path, walk: Walk, slot?: HtmlSlot): FieldValue | null {
  const field = referencedField(ref, walk);
  const value = field && valueAtPath(walk.values, ref);

  if (field === undefined || value === undefined) return absentValue(ref, field, walk);

  const placed = placedValue(value, path, field, slot);

  if ('value' in placed) return placed.value;

  if (!walk.unsafe.has(ref)) walk.unsafe.set(ref, placed.issue);

  return null;
}

// A dotted reference with nothing at its path: an optional text property writes nothing, anything else is an issue
// (a key the field does not declare, or no value there). Without values, or when the field itself has no value
// (its own issue says why), the placeholder stays.
function absentValue(ref: string, field: TemplateField | undefined, walk: Walk): FieldValue | null {
  const head = headOf(ref);

  if (walk.probe || !ref.includes('.') || !Object.hasOwn(walk.values, head)) return null;

  if (field !== undefined && field.required !== true && hasEmptyValue(field)) return '';

  const issue = field === undefined ? unknownPathIssue(ref, walk.declared.get(head)) : missingPathIssue(ref);

  if (!walk.unsafe.has(ref)) walk.unsafe.set(ref, issue);

  return null;
}

type Placed = { value: FieldValue } | { issue: FieldIssue };

// The value where it lands, checked by the sink table (a list or object: each text where it lands, escaped under
// `html`), or the issue that refuses it.
function placedValue(value: FieldValue, path: Path, field: TemplateField, slot?: HtmlSlot): Placed {
  if (isStructured(value) && isRawFilterValue(path)) return { issue: unsafeIssue(field, path) };

  const found: { issue?: FieldIssue } = {};

  function check(text: string, at: Path): boolean {
    const refusal = contentRefusal(text, at, at === path ? slot : undefined);

    found.issue ??= refusal ? issueOf(refusal, field, at) : undefined;

    return refusal === null;
  }

  const placed = isStructured(value)
    ? placedContent(value, path, check, () => {
        found.issue ??= structureIssue(field);
      })
    : check(String(value), path) && value;

  return found.issue === undefined ? { value: placed as FieldValue } : { issue: found.issue };
}

function otherForm(value: FieldValue, field: TemplateField): FieldValue | null {
  if (typeof value === 'number') return String(value);

  return field.type === 'enum' && typeof value === 'string' && NUMERIC_TEXT.test(value) ? Number(value) : null;
}

function fillWhole(text: string, ref: string, path: Path, walk: Walk): unknown {
  walk.substitutions.push({ path: path.join('.'), field: headOf(ref), whole: true });

  const value = slotValue(ref, path, walk);

  if (value === null) return text;

  spendPlaced(walk.budget, headOf(ref), value);

  const alternative = otherForm(value, referencedField(ref, walk) as TemplateField);

  if (alternative !== null) walk.candidates.push({ path, alternative });

  return value;
}

// Markup (the `html` of a layer, of the poster footer, any `html` key): a value is text inside HTML, so it is
// always escaped, never placed whole, whatever the field's type.
function isHtmlSlot(path: Path): boolean {
  return path.at(-1) === 'html';
}

function fillString(text: string, path: Path, walk: Walk): unknown {
  const whole = WHOLE_PLACEHOLDER.exec(text);
  const html = isHtmlSlot(path);

  if (whole && !html && walk.declared.has(headOf(whole[1]))) return fillWhole(text, whole[1], path, walk);

  const first = HAS_PLACEHOLDER.exec(text);

  // The replace copies the whole text: charged before it is built, as each value it writes.
  if (first) spendText(walk.budget, headOf(first[1]), text.length);

  const slots = html ? slotsOf(text) : undefined;
  const pieces = writtenPieces();
  const out = text.replace(PLACEHOLDER, (match, ref: string, offset: number) => {
    const value = fieldText(match, ref, path, walk, slots && (() => slots(offset)));

    const content = value !== match;

    pieces.note(value, content, content && isStylesSink(path, slots?.(offset)), content ? slots?.(offset) : undefined);

    return value;
  });

  return assembled(out, text, path, walk, pieces.joined(text, out, PLACEHOLDER));
}

// What one placeholder of a declared field writes inside a longer text, or the placeholder when it may not.
function fieldText(match: string, ref: string, path: Path, walk: Walk, slot?: () => HtmlSlot): string {
  if (!walk.declared.has(headOf(ref))) return match;

  walk.substitutions.push({ path: path.join('.'), field: headOf(ref), whole: false });

  const value = slotValue(ref, path, walk, slot?.());
  const field = referencedField(ref, walk);

  if (value === null || field === undefined) return match;

  if (isStructured(value)) {
    walk.unsafe.set(ref, structuredInTextIssue(ref));

    return match;
  }

  return charged(walk.budget, headOf(ref), slot ? markupText(String(value)) : walk.encode(value, field));
}

// Pieces of a field may not spell a partial ref, or a fetch or a comment in styles (`joined`), either.
function assembled(out: string, text: string, path: Path, walk: Walk, joined: string | null): string {
  const ref = [...text.matchAll(PLACEHOLDER)].map((match) => match[1]).find((name) => walk.declared.has(headOf(name)));
  const field = ref === undefined ? undefined : referencedField(ref, walk);

  if (ref === undefined || field === undefined) return out;

  if (joined !== null) {
    walk.unsafe.set(ref, styleIssue(field, path, 'the text beside another value', joined));

    return text;
  }

  if (!assemblesStructure(out, text, path)) return out;

  walk.unsafe.set(ref, structureIssue(field));

  return text;
}

function isDeclarations(path: Path, key: string): boolean {
  return path.length === 1 && path[0] === 'global' && key === 'fields';
}

function fill(node: unknown, path: Path, walk: Walk): unknown {
  if (typeof node === 'string') return fillString(node, path, walk);

  spendVisit(walk.budget, 'fields', node);

  if (Array.isArray(node)) return node.map((item, index) => fill(item, [...path, index], walk));

  if (node === null || typeof node !== 'object') return node;

  // The declarations are consumed: dropped from the resolved descriptor, never rewritten.
  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => !isDeclarations(path, key))
      .map(([key, value]) => [key, fill(value, [...path, key], walk)])
  );
}

export function resolveFields<T>(
  descriptor: T,
  provided?: Provided,
  options: ResolveFieldsOptions = {}
): ResolvedFields<T> {
  if (!declaresFields(descriptor)) return { descriptor, values: {}, substitutions: [], issues: [] };

  const fields = declaredFields((descriptor as { global?: unknown }).global);
  const values: Record<string, FieldValue> = {};
  const issues: FieldIssue[] = [];

  for (const field of fields) {
    const outcome = fieldOutcome(field, provided, options);

    if (outcome.value !== undefined) values[field.name] = outcome.value;

    if (outcome.issue) issues.push(outcome.issue);
  }

  const walk: Walk = {
    declared: new Map(fields.map((field) => [field.name, field])),
    values,
    encode: options.encode ?? ((value) => (isStructured(value) ? JSON.stringify(value) : String(value))),
    substitutions: [],
    candidates: [],
    unsafe: new Map(),
    budget: options.budget ?? requestBudget(),
    probe: options.probe ?? false,
  };
  const filled = withinBudget(() => fill(descriptor, [], walk));

  if (filled instanceof PartialError) {
    return { descriptor, values, substitutions: [], issues: [...issues, budgetIssue(filled)] };
  }

  settleSlotTypes(filled, walk.candidates);

  return {
    descriptor: filled as T,
    values,
    substitutions: walk.substitutions,
    issues: [...issues, ...walk.unsafe.values()],
  };
}

export class FieldResolutionError extends Error {
  constructor(readonly issues: FieldIssue[]) {
    super(`Template fields: ${issues.map((issue) => issue.message).join('; ')}`);
    this.name = 'FieldResolutionError';
  }
}

/** Strict resolution for a render: the resolved descriptor, or a FieldResolutionError naming every issue. */
export function assertFieldsResolved<T>(descriptor: T, provided?: Provided, options: ResolveFieldsOptions = {}): T {
  const resolved = resolveFields(descriptor, provided, { ...options, probe: false });

  if (resolved.issues.length > 0) throw new FieldResolutionError(resolved.issues);

  return resolved.descriptor;
}
