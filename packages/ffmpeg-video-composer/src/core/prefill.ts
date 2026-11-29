import { isBag, scopeValue, type Scopes } from './scopes';
import { withContentVariables } from './content-variables';
import { isStructure, STRUCTURE_CODE, STRUCTURE_HINT } from './partial-variable-guards';
import { spendCopy, spendText, spendVisit, type VariableBudget } from './partial-budget';
import { requestBudget } from './request-budget';
import type { ValidationError } from '../services/validation/types';

// Pre-fill of partial ref variables. Fields, `{{ project.* }}` and the merged scopes are resolved AFTER the
// partials expand, so a partial that escapes its values (`escape: true`) would see the placeholder itself, not
// the copy. Before the partials expand, the `variables` of every authored partial ref (and nothing else) are
// filled from the scopes known then:
//
//   - a merged scope (`global.scopes`, core/scopes.ts) and `project`: in a partial that escapes its values,
//     any value; in any other partial only a value that holds no text (a number, a switch, null, a list or an
//     object of those). There a text keeps its placeholder: the partial writes it where it wants, and the pass
//     that fills it afterwards (core/scope-fill.ts, the project fill) knows the slot and guards it, which this
//     pass cannot;
//   - a declared field, in a partial that escapes its values (elsewhere the field pass fills it later, with
//     its own escaping and filter guards, exactly as before);
//   - the item of a `repeat` already expanded: what is left of it has no value.
//
// A placeholder that is the whole string takes the typed value; with no value its key is dropped, so the
// partial's own default applies (null is a value: it switches the feature off). A list or an object its
// placeholders left empty is dropped the same way. Inside a longer string a scalar is written, and a
// placeholder with no value is an error naming it. A filled value goes through the partial's own guards when
// it expands, and may not carry a placeholder a later pass would fill.

type Bag = Record<string, unknown>;

export interface PrefillContext {
  /** `project` and every merged scope, by name. */
  scopes: Scopes;
  /** What of them came from content (core/scopes.ts contentScopes); default: all of it. */
  content?: Scopes;
  /** The typed value of each declared field that has one. */
  fields: Scopes;
  fieldNames: ReadonlySet<string>;
  /** The scope names of the template's repeats (`item`): expanded already, so what is left has no value. */
  repeatNames: ReadonlySet<string>;
  /** Validating the template on its own (no values): a placeholder with no value is never an error. */
  lenient: boolean;
  /** The text budget of the whole expansion (core/partial-budget.ts); default: one for this call. */
  budget?: VariableBudget;
}

const REFERENCE = String.raw`\w+(?:\.\w+)*`;
const WHOLE = new RegExp(String.raw`^\{\{\s*(${REFERENCE})\s*\}\}$`);
const PLACEHOLDER = new RegExp(String.raw`\{\{\s*(${REFERENCE})\s*\}\}`, 'g');
const HAS_PLACEHOLDER = new RegExp(PLACEHOLDER.source);
const SCALAR = new Set(['string', 'number', 'boolean']);
const DROP = Symbol('drop');
// NOT_OURS: a name this pass does not know (a partial variable, a global variable, a form value).
const NOT_OURS = Symbol('not-ours');

interface Walk {
  context: PrefillContext;
  /** The partial of the ref being filled escapes its values. */
  escape: boolean;
  /** Variables of the enclosing inline partials: a placeholder naming one is theirs. */
  shadowed: ReadonlySet<string>;
  errors: ValidationError[];
  budget: VariableBudget;
  /** The fields and scope values read while one ref variable is filled: that variable carries content. */
  reads?: string[];
}

function prefillError(path: string, code: string, message: string, hint: string): ValidationError {
  return { path, code, message, hint, kind: 'judgement' };
}

function owns(holder: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(holder, key);
}

function holdsText(value: unknown): boolean {
  if (typeof value === 'string') return true;

  if (Array.isArray(value)) return (value as unknown[]).some(holdsText);

  return isBag(value) && Object.values(value).some(holdsText);
}

// A scope value on its way into a partial: one that does not escape only takes what holds no text.
function scoped(reference: string, walk: Walk): unknown {
  const found = scopeValue(walk.context.scopes, reference);

  return walk.escape || !holdsText(found) ? found : NOT_OURS;
}

function resolve(reference: string, walk: Walk): unknown {
  const found = source(reference, walk);

  // Content with no value is not read: the key is dropped and the partial's own default (template text) applies.
  if (found !== NOT_OURS && found !== undefined && fromContent(reference, walk.context)) walk.reads?.push(reference);

  return found;
}

// A field is content; a scope value is when its content layer has it (not the template's own default).
function fromContent(reference: string, context: PrefillContext): boolean {
  const head = reference.split('.')[0];

  if (!owns(context.scopes, head) || context.content === undefined) return true;

  return scopeValue(context.content, reference) !== undefined;
}

function source(reference: string, walk: Walk): unknown {
  const head = reference.split('.')[0];
  const { scopes, fields, fieldNames, repeatNames } = walk.context;

  if (walk.shadowed.has(head)) return NOT_OURS;

  if (owns(scopes, head)) return scoped(reference, walk);

  if (repeatNames.has(head)) return undefined;

  return walk.escape && fieldNames.has(head) ? scopeValue(fields, reference) : NOT_OURS;
}

function knownHead(head: string, context: PrefillContext): boolean {
  return owns(context.scopes, head) || context.fieldNames.has(head);
}

// A value is copy or a setting, never template text: a placeholder in it that a later pass would fill is refused.
function carriesPlaceholder(value: unknown, context: PrefillContext): string | undefined {
  if (typeof value === 'string') {
    return [...value.matchAll(PLACEHOLDER)].find((match) => knownHead(match[1].split('.')[0], context))?.[0];
  }

  if (Array.isArray(value)) {
    return (value as unknown[]).map((item) => carriesPlaceholder(item, context)).find((found) => found !== undefined);
  }

  if (!isBag(value)) return undefined;

  return Object.values(value)
    .map((item) => carriesPlaceholder(item, context))
    .find((found) => found !== undefined);
}

function checked(value: unknown, path: string, walk: Walk, reference = ''): unknown {
  if (isStructure(value, [])) {
    walk.errors.push(
      prefillError(
        path,
        STRUCTURE_CODE,
        `The value of "${reference}" would be a partial ref or a section: content never supplies structure`,
        STRUCTURE_HINT
      )
    );

    return DROP;
  }

  const placeholder = carriesPlaceholder(value, walk.context);

  if (placeholder === undefined) return value;

  // A string of the template's own scope defaults that writes a project or content value inside its text: an
  // escaping partial would guard the whole string as copy, its css braces and markup included.
  if (reference !== '' && !fromContent(reference, walk.context)) {
    walk.errors.push(
      prefillError(
        path,
        'prefill_scope_text_in_escaping_ref',
        `The scope string "{{ ${reference} }}" writes a value of the project or the content inside its own text, and this partial escapes its values`,
        `Pass the value itself to the partial (${placeholder}), or use the string outside a partial that escapes its values.`
      )
    );

    return DROP;
  }

  walk.errors.push(
    prefillError(
      path,
      'prefill_placeholder_in_value',
      `The value given here carries the placeholder "${placeholder}"`,
      'A value is copy or a setting: write the text itself, not a placeholder.'
    )
  );

  return DROP;
}

function unresolved(placeholder: string, path: string, walk: Walk): string {
  if (walk.context.lenient) return '';

  walk.errors.push(
    prefillError(
      path,
      'prefill_unresolved',
      `Placeholder "${placeholder}" has no value to write inside the text`,
      'Give it a value (content, project file or a scope default), or use the placeholder alone so the default applies.'
    )
  );

  return placeholder;
}

function fillString(text: string, path: string, walk: Walk): unknown {
  const whole = WHOLE.exec(text);
  const found = whole ? resolve(whole[1], walk) : NOT_OURS;

  if (whole && found !== NOT_OURS) return found === undefined ? DROP : checked(found, path, walk, whole[1]);

  const budget = walk.budget;

  spendCopy(budget, path, text, HAS_PLACEHOLDER);

  return text.replace(PLACEHOLDER, (match, reference: string) => {
    const value = resolve(reference, walk);

    if (value === NOT_OURS) return match;

    if (value === null) return '';

    if (!SCALAR.has(typeof value)) return unresolved(match, path, walk);

    const safe = checked(value, path, walk, reference);
    const out = safe === DROP ? match : String(safe);

    spendText(budget, path, out.length);

    return out;
  });
}

function fillNode(node: unknown, path: string, walk: Walk): unknown {
  if (typeof node === 'string') return fillString(node, path, walk);

  spendVisit(walk.budget, path, node);

  if (Array.isArray(node)) {
    const items = (node as unknown[]).map((item, at) => fillNode(item, `${path}[${at}]`, walk));
    const kept = items.filter((item) => item !== DROP);

    return kept.length === 0 && items.length > 0 ? DROP : kept;
  }

  if (!isBag(node)) return node;

  const entries = Object.entries(node).map(([key, value]) => [key, fillNode(value, `${path}.${key}`, walk)] as const);
  const kept = entries.filter(([, value]) => value !== DROP);

  return kept.length === 0 && entries.length > 0 ? DROP : Object.fromEntries(kept);
}

function mentions(node: unknown): boolean {
  if (typeof node === 'string') return node.includes('{{');

  if (Array.isArray(node)) return (node as unknown[]).some(mentions);

  return isBag(node) && Object.values(node).some(mentions);
}

// Each variable filled on its own: one that took a field or a scope value carries that content (by its
// reference, `evidence.headline`), so the partial guards it wherever it lands and hands it on to nested refs,
// escaping or not, as it does for a repeat item.
function filledVariables(variables: Bag, path: string, walk: Walk, marks: Map<string, string>): Bag {
  const entries = Object.entries(variables).map(([key, value]) => {
    const reads: string[] = [];
    const filled = fillNode(value, `${path}.${key}`, { ...walk, reads });

    if (reads.length > 0 && filled !== DROP) marks.set(key, [...new Set(reads)].join(', '));

    return [key, filled] as const;
  });

  return Object.fromEntries(entries.filter(([, value]) => value !== DROP));
}

function fillRef(ref: Bag, path: string, walk: Walk, escaping: ReadonlySet<string>): Bag {
  const variables = isBag(ref.variables) ? ref.variables : undefined;
  const inline = Array.isArray(ref.sections);
  const escape = !inline && typeof ref.ref === 'string' && escaping.has(ref.ref.trim());
  const marks = new Map<string, string>();
  const filled =
    variables && mentions(variables)
      ? filledVariables(variables, `${path}.variables`, { ...walk, escape }, marks)
      : variables;
  const out = filled === variables ? ref : withContentVariables({ ...ref, variables: filled }, marks);

  if (!inline) return out;

  // The sections of an inline partial read its own variables: a placeholder naming one is left to it.
  const shadowed = new Set([...walk.shadowed, ...Object.keys(variables ?? {})]);
  const inner = fillSections(ref.sections as unknown[], `${path}.sections`, { ...walk, shadowed }, escaping);

  return inner === ref.sections ? out : { ...out, sections: inner };
}

function fillSections(sections: unknown[], path: string, walk: Walk, escaping: ReadonlySet<string>): unknown[] {
  const filled = sections.map((section, at) =>
    isBag(section) && section.type === 'partial' ? fillRef(section, `${path}[${at}]`, walk, escaping) : section
  );

  return filled.every((section, at) => section === sections[at]) ? sections : filled;
}

function escapingPartials(descriptor: Bag): Set<string> {
  const partials = Array.isArray(descriptor.partials) ? (descriptor.partials as unknown[]) : [];
  const ids = partials.flatMap((partial) =>
    isBag(partial) && partial.escape === true && typeof partial.id === 'string' ? [partial.id] : []
  );

  return new Set(ids);
}

/** The scope name of every `repeat` in the template (`as`, default `item`). */
export function repeatScopeNames(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) {
    for (const item of node as unknown[]) repeatScopeNames(item, found);

    return found;
  }

  if (!isBag(node)) return found;

  if (isBag(node.repeat)) found.add(typeof node.repeat.as === 'string' ? node.repeat.as : 'item');

  for (const value of Object.values(node)) repeatScopeNames(value, found);

  return found;
}

/**
 * The descriptor with the `variables` of every authored partial ref filled from the scopes, and what could not
 * be (`prefill_unresolved`, `prefill_placeholder_in_value`, `prefill_scope_text_in_escaping_ref`). A descriptor
 * whose refs hold no placeholder is returned as it is.
 */
export function prefillRefVariables<T>(
  descriptor: T,
  context: PrefillContext
): { descriptor: T; errors: ValidationError[] } {
  if (!isBag(descriptor) || !Array.isArray(descriptor.sections)) return { descriptor, errors: [] };

  const walk: Walk = {
    context,
    escape: false,
    shadowed: new Set(),
    errors: [],
    budget: context.budget ?? requestBudget(),
  };
  const sections = fillSections(descriptor.sections as unknown[], 'sections', walk, escapingPartials(descriptor));

  return {
    descriptor: sections === descriptor.sections ? descriptor : { ...descriptor, sections },
    errors: walk.errors,
  };
}
