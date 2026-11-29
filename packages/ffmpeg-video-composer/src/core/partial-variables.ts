import {
  chosen,
  deeper,
  gatedOff,
  isValue,
  lookup,
  owns,
  refuseAsStructure,
  spend,
  unsafe,
  movedByTemplate,
  type Found,
  type PartialValue,
  type Scope,
  type VariableOptions,
  type Variables,
} from './partial-scope';
import { spendCopy, spendText, spendVisit } from './partial-budget';
import { requestBudget } from './request-budget';
import { contentVariables, NO_CONTENT, withContentVariables } from './content-variables';
import { failClosed, isBag, sourcesOf } from './partial-content-marks';
import { contextOf, FIRST, gatesSeen, mentionsWhen, WHEN } from './partial-when';
import {
  assemblesStructure,
  contentRefusal,
  markupText,
  isStructure,
  isStylesSink,
  slotsOf,
  writtenPieces,
  type ContentRefusal,
  type HtmlSlot,
} from './partial-variable-guards';

export { MAX_VARIABLE_DEPTH, type PartialValue, type VariableOptions } from './partial-scope';
export {
  MAX_EXPANDED_NODES,
  MAX_EXPANDED_TEXT,
  MAX_WRITTEN_CHARS,
  spendBudget,
  variableBudget,
  type VariableBudget,
} from './partial-budget';

const OMIT = Symbol('omit');
// NONE: not a whole-string placeholder to fill.
const NONE = Symbol('none');
const REFERENCE = String.raw`\w+(?:\.\w+)*`;
const WHOLE = new RegExp(String.raw`^\{\{\s*(${REFERENCE})\s*\}\}$`);
const PLACEHOLDER = new RegExp(String.raw`\{\{\s*(${REFERENCE})\s*\}\}`, 'g');
const HAS_PLACEHOLDER = new RegExp(PLACEHOLDER.source);
// A value where it is written. Outside an escaping partial it goes in as given, unless it carries content; in
// one, or as content, it goes through the sink table (core/partial-variable-guards.ts) and is escaped in markup.
function guarded(text: string, scope: Scope, name: string, slot: () => HtmlSlot = () => 'content'): string {
  if (scope.options.content?.has(name) !== true && scope.options.escape !== true) return text;

  return scope.handedOn === true && isValue(scope, name)
    ? handedText(text, scope, name)
    : sunk(text, scope, name, slot);
}

// A value through the sink table where it lands, escaped in markup.
function sunk(text: string, scope: Scope, name: string, slot: () => HtmlSlot): string {
  const html = scope.context === 'html';
  const refusal = contentRefusal(text, scope.path, html ? (scope.slot ?? slot()) : undefined);

  if (refusal) refuseValue(refusal, scope, name);

  return html ? markupText(text) : text;
}

// Content handed on to a nested ref goes on marked (handedOn), so the inner partial guards it where it writes it:
// here only structure is refused, whatever the name of the variable it fills.
function handedText(text: string, scope: Scope, name: string): string {
  if (isStructure(text, scope.path)) refuseAsStructure(scope, name);

  return text;
}

// The partial's own defaults may name a node's type; a value the ref gives, or content, may not make it a ref.
function refuseValue(refusal: ContentRefusal, scope: Scope, name: string): void {
  if (!refusal.structure) unsafe(scope, name, refusal.where, refusal.what);

  if (isValue(scope, name)) refuseAsStructure(scope, name);
}

// Stepping into a typed variable: guarded against a circle, and against a chain too long.
function inside(scope: Scope, reference: string, slot?: HtmlSlot): Scope {
  const head = reference.split('.')[0];

  return {
    ...scope,
    chain: new Set(scope.chain).add(head),
    depth: deeper(scope),
    slot: scope.slot ?? (slot === 'content' ? undefined : slot),
    value: scope.value ?? (isValue(scope, head) ? head : undefined),
  };
}

// A placeholder that is the whole string takes the variable as it is: a number stays a number, a list or an
// object lands as one (its own placeholders filled from the other variables), and null leaves the slot out.
// A text variable is a value, never re-scanned; text read by a path inside a list or an object is filled.
function fillWhole(reference: string, scope: Scope): unknown {
  const found = lookup(reference, scope);

  if (found.kind === 'missing') return NONE;

  if (found.kind === 'absent') return OMIT;

  const { value } = found;
  const name = reference.split('.')[0];

  if (typeof value === 'string' && !reference.includes('.')) return guarded(value, scope, name);

  if (typeof value === 'object') refuseStructure(value, scope, name);

  if (typeof value === 'string' || typeof value === 'object') return fill(value, inside(scope, reference));

  return value;
}

// Content never supplies structure (R20, R21): a ref or section shape, an object placed where a section goes, or
// a `type` that makes a node a partial ref.
function refuseStructure(value: unknown, scope: Scope, name: string): void {
  if (scope.options.content?.has(name) && isStructure(value, scope.path)) refuseAsStructure(scope, name);
}

function written(found: Found, match: string, scope: Scope, reference: string, slot: () => HtmlSlot): string {
  if (found.kind === 'missing') return match;

  if (found.kind === 'absent') return '';

  const { value } = found;
  const name = reference.split('.')[0];

  if (typeof value === 'object') return match;

  if (typeof value !== 'string') return String(value);

  if (!reference.includes('.')) return guarded(value, scope, name, slot);

  const nested = inside(scope, reference, slot());

  return nested.value === undefined ? fillText(value, nested) : guarded(value, nested, nested.value, slot);
}

// Inside a longer string only a scalar is written (an absent one as nothing); a list or an object is left as
// written.
function fillText(text: string, scope: Scope): string {
  const values: string[] = [];

  spendCopy(scope.spent, scope.options.path ?? 'partial', text, HAS_PLACEHOLDER);
  const slots = scope.context === 'html' ? slotsOf(text) : () => 'content' as const;
  const pieces = writtenPieces();
  const out = text.replace(PLACEHOLDER, (match, reference: string, offset: number) => {
    const found = lookup(reference, scope);
    const value = written(found, match, scope, reference, () => slots(offset));
    const content = found.kind === 'value' && isValue(scope, reference.split('.')[0]);

    if (content) values.push(reference.split('.')[0]);

    const slot = content && scope.context === 'html' && scope.slot === undefined ? slots(offset) : undefined;

    pieces.note(value, content, content && isStylesSink(scope.path, scope.slot ?? slots(offset)), slot);
    spendText(scope.spent, scope.options.path ?? 'partial', value.length);

    if (scope.chain.size > 0) spend(scope, 1, value.length);

    return value;
  });

  // Pieces of a value may not spell a partial ref, or a fetch or a comment in styles, either, nor may a template value
  // written before one move it into another markup slot (then the template's doing, and named as such).
  const joined = pieces.joined(text, out, PLACEHOLDER);
  const mover = joined === null ? null : pieces.mover(text, PLACEHOLDER);

  if (mover !== null) movedByTemplate(scope, mover.moved.split('.')[0], mover.by);

  const moved = pieces.moved(text, PLACEHOLDER)?.split('.')[0];

  if (joined !== null) unsafe(scope, moved ?? values[0], 'the text beside another value', joined);

  if (values.length > 0 && assemblesStructure(out, text, scope.path)) refuseAsStructure(scope, values[0]);

  return out;
}

function fillString(text: string, scope: Scope): unknown {
  if (scope.value !== undefined) return guarded(text, scope, scope.value);

  const whole = WHOLE.exec(text);
  const filled = whole ? fillWhole(whole[1], scope) : NONE;

  if (filled === NONE) return fillText(text, scope);

  if (typeof filled === 'string') spendText(scope.spent, scope.options.path ?? 'partial', filled.length);

  // A text a typed variable lands is written once per copy of that variable.
  if (typeof filled === 'string' && scope.chain.size > 0) spend(scope, 0, filled.length);

  return filled;
}

function fill(node: unknown, scope: Scope): unknown {
  if (scope.chain.size > 0) spend(scope, 1, typeof node === 'string' ? node.length : 0);

  if (typeof node === 'string') return fillString(node, scope);

  if (node === null || typeof node !== 'object') return node;

  spendVisit(scope.spent, scope.options.path ?? 'partial', node);

  // Depth counts once a typed variable is being expanded: the sections themselves may be as deep as authored.
  const below = { ...scope, depth: scope.chain.size > 0 ? deeper(scope) : scope.depth, slot: undefined };

  if (Array.isArray(node)) {
    return node.map((item, at) => fill(item, { ...below, path: [...scope.path, at] })).filter((item) => item !== OMIT);
  }

  return objectNode(node as Record<string, unknown>, below, scope);
}

function objectNode(node: Record<string, unknown>, below: Scope, scope: Scope): unknown {
  if (!owns(node, FIRST)) return gatedOff(node, scope) ? OMIT : filledObject(node, below, scope);

  const picked = chosen(node as PartialValue, scope, scope.value ?? FIRST);

  return picked === null ? OMIT : fill(picked, scope);
}

// An object of the sections. Inside a partial that holds content, each object notes the content it reads, so
// a partial ref it turns out to be hands that content on, whatever shape the ref was written in.
function filledObject(node: Record<string, unknown>, below: Scope, scope: Scope): unknown {
  const content = scope.options.content;

  if (content === undefined) return objectOf(node, below, scope, new Map(contentVariables(node) ?? NO_CONTENT));

  // Inside a content value (an item object placed whole) everything this object holds is content.
  const own = new Set<string>(scope.value !== undefined && content.has(scope.value) ? [scope.value] : []);
  const marks = new Map(contentVariables(node) ?? NO_CONTENT);
  const out = objectOf(node, { ...below, reads: [...(below.reads ?? []), own] }, scope, marks);

  return withContentVariables(out, failClosed(node, out, own, content, marks));
}

function objectOf(node: Record<string, unknown>, below: Scope, scope: Scope, marks: Map<string, string>) {
  const literalRef = node.type === 'partial' && (scope.options.content !== undefined || scope.options.escape === true);
  const entries = Object.entries(node)
    .filter(([key]) => key !== WHEN)
    .map(([key, value]) => {
      const inner = { ...below, context: contextOf(key, value), path: [...scope.path, key] };

      if (literalRef && key === 'variables' && isBag(value)) return [key, handedOn(value, inner, marks)] as const;

      return [key, fill(value, inner)] as const;
    });

  return withContentVariables(Object.fromEntries(entries.filter(([, value]) => value !== OMIT)), marks);
}

// The variables of a partial ref inside the partial, each filled on its own: one that read a content variable
// of this partial, directly, through a default or variant object, or through another variable, carries that
// content, so the partial it brings in guards it too.
function handedOn(variables: Record<string, unknown>, scope: Scope, marks: Map<string, string>): unknown {
  const content = scope.options.content;
  const entries = Object.entries(variables).map(([key, value]) => {
    // A ref that is itself a value (content, or given to an escaping partial) hands it on, whatever its variables read.
    const reads = new Set<string>(scope.value !== undefined && isValue(scope, scope.value) ? [scope.value] : []);
    const filled = fill(value, {
      ...scope,
      context: contextOf(key, value),
      path: [...scope.path, key],
      reads: [...(scope.reads ?? []), reads],
      handedOn: true,
    });

    // Left out (content with no value), the inner partial's own default applies: template text, not content.
    if (reads.size > 0 && filled !== OMIT) marks.set(key, sourcesOf(reads, content));

    return [key, filled] as const;
  });

  return Object.fromEntries(entries.filter(([, value]) => value !== OMIT));
}

// Deep-replace every `{{ key }}` placeholder in a partial's sections with the matching ref variable.
// Keys absent from `variables` are left untouched, so a partial may still reference global template
// variables (resolved later by the engine). Throws a PartialError on an expansion past the budget, a bad
// `$when`, or (escaping partial) a value that could rewrite the styles it is written into.
export function applyVariables<T>(node: T, variables: Variables, options: VariableOptions = {}): T {
  const spent = options.budget ?? requestBudget();

  // Nothing to fill: the sections go through as they are (the same objects), unless a `$when` needs reporting.
  if (Object.keys(variables).length === 0 && !mentionsWhen(node, gatesSeen(spent))) return node;

  const scope: Scope = {
    variables,
    options,
    spent,
    chain: new Set(),
    depth: 0,
    context: 'text',
    path: [],
  };

  return fill(node, scope) as T;
}
