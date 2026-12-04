import { PartialError } from './partial-error';
import { spendBudget, type VariableBudget } from './partial-budget';
import type { ContentVariables } from './content-variables';
import { isBag } from './partial-content-marks';
import { FIRST, firstCases, WHEN, type Context } from './partial-when';
import { STRUCTURE_CODE, STRUCTURE_HINT, type HtmlSlot } from './partial-variable-guards';

// The scope of the partial variable fill (core/partial-variables.ts): its options, how a reference is looked up
// (paths, `$when` gates, `$first` cases), and the refusals every step of the fill shares.

/** A partial variable: text, or a typed value (number, boolean, list, object); `null` means "absent". */
export type PartialValue = string | number | boolean | null | PartialValue[] | { [key: string]: PartialValue };

export type Variables = Readonly<Record<string, PartialValue>>;

export interface VariableOptions {
  /** The authored path of the ref, reported by a refusal. */
  path?: string;
  /** The partial sets `escape: true`: a value is escaped in `html` and refused where it could rewrite `css`. */
  escape?: boolean;
  /** The variables the ref gives itself. In an escaping partial every string under them is a value. */
  given?: ReadonlySet<string>;
  /**
   * The variables that carry content (a repeat item), by the path of that content (`rows[1].size`). In any
   * partial they are guarded as in one that escapes, and handed on to the partial refs they reach.
   */
  content?: ContentVariables;
  /** The budget of the whole expansion, shared by every ref of a descriptor; default: one for this call. */
  budget?: VariableBudget;
}

/** How deep typed variables may nest (lists, objects, and variables naming variables). */
export const MAX_VARIABLE_DEPTH = 64;

const REFERENCE = String.raw`\w+(?:\.\w+)*`;
// A `$when` test: a variable that is there, `name=value` one equal to a value, `!` in front the opposite.
const TEST = new RegExp(`^(!?)(${REFERENCE})(?:=([\\w.-]+))?$`);

export interface Scope {
  variables: Variables;
  options: VariableOptions;
  /** Shared by the whole expansion, so a variable that multiplies is stopped wherever it lands. */
  spent: VariableBudget;
  /** The typed variables being expanded, so one that names itself keeps its placeholder. */
  chain: ReadonlySet<string>;
  depth: number;
  /** The key the text sits under: the markup (`html`) or the styles (`css`) of an html layer, or anything else. */
  context: Context;
  /** Where the node being filled sits in the sections, so a raw filter value is known for what it is. */
  path: ReadonlyArray<string | number>;
  /** Where in the markup the enclosing placeholder stood, when it was not plain content. */
  slot?: HtmlSlot;
  /** The ref-given variable being expanded in an escaping partial: its strings are values, not template text. */
  value?: string;
  /** Where the content variables read are noted: one set per enclosing nested partial ref and variable. */
  reads?: ReadonlyArray<Set<string>>;
  /** Filling the variables of a nested ref: the slot is not known, content goes on marked and is guarded there. */
  handedOn?: boolean;
}

export type Found = { kind: 'value'; value: PartialValue } | { kind: 'absent' } | { kind: 'missing' };

export const ABSENT: Found = { kind: 'absent' };
export const MISSING: Found = { kind: 'missing' };

export function owns(holder: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(holder, key);
}

export function refuse(scope: Scope, code: string, message: string, hint?: string): never {
  throw new PartialError(scope.options.path ?? 'partial', code, message, hint);
}

export function deeper(scope: Scope): number {
  if (scope.depth >= MAX_VARIABLE_DEPTH) {
    refuse(
      scope,
      'partial_variables_too_deep',
      `Partial variables nest deeper than ${MAX_VARIABLE_DEPTH} levels`,
      'A variable may name another, but not in a chain this long (or a circle of $when).'
    );
  }

  return scope.depth + 1;
}

export function spend(scope: Scope, nodes: number, chars = 0): void {
  spendBudget(scope.spent, scope.options.path ?? 'partial', nodes, chars);
}

// `$when` on an object: the tests it needs. The object is left out unless each holds: `name` is there (not
// null, not false, not an empty text, and not itself left out), `name=value` is there and equal to the value, `!` negates.
export function gatedOff(holder: unknown, scope: Scope): boolean {
  if (!isBag(holder) || !owns(holder, WHEN)) return false;

  const when = holder[WHEN];
  const tests = (Array.isArray(when) ? when : [when]).map((test) =>
    typeof test === 'string' ? TEST.exec(test) : null
  );

  // false and null read as absent: a test against either could never hold, so it is no test.
  if (tests.length === 0 || tests.some((test) => test === null || test[3] === 'false' || test[3] === 'null')) {
    refuse(scope, 'partial_when_invalid', '$when takes a variable name or a list of them');
  }

  return !(tests as RegExpExecArray[]).every(([, not, name, value]) => present(name, value, scope) !== (not === '!'));
}

// `$first`: the first case whose `$when` holds, or null. A given value or content never chooses: it is structure.
export function chosen(holder: PartialValue, scope: Scope, name: string): PartialValue {
  if (!isBag(holder) || !owns(holder, FIRST)) return holder;

  if (isValue(scope, name) || scope.value !== undefined) refuseAsStructure(scope, name);

  const cases = firstCases(holder);

  if (typeof cases === 'string') refuse(scope, 'partial_when_invalid', cases);

  return gatedOff(holder, scope)
    ? null
    : ((cases as PartialValue[]).find((c) => c !== null && !gatedOff(c, scope)) ?? null);
}

export function present(reference: string, expected: string | undefined, scope: Scope): boolean {
  spend(scope, 1);

  const found = lookup(reference, { ...scope, depth: deeper(scope) }, true);

  if (found.kind === 'missing') {
    refuse(scope, 'partial_when_unknown', `$when names "${reference}", which is not a variable of the partial`);
  }

  if (found.kind !== 'value' || found.value === false || found.value === '') return false;

  const value = found.value;

  return expected === undefined || (typeof value !== 'object' && String(value) === expected);
}

export function child(holder: PartialValue, key: string): PartialValue | undefined {
  if (Array.isArray(holder)) return /^\d+$/.test(key) ? holder[Number(key)] : undefined;

  if (typeof holder !== 'object' || holder === null) return undefined;

  return owns(holder, key) ? holder[key] : undefined;
}

// A content variable read, noted for every nested partial ref being filled around it.
export function noteRead(head: string, scope: Scope): void {
  if (!isValue(scope, head)) return;

  for (const reads of scope.reads ?? []) reads.add(head);
}

// What a key nothing answers is, when `pastEnd`: absent for an index past the end of a list, and for any key under a
// value the ref gives (it may leave an optional key out). Else missing.
function unanswered(holder: PartialValue, key: string, pastEnd: boolean, given: boolean): Found {
  if (!pastEnd) return MISSING;

  return given || (Array.isArray(holder) && /^\d+$/.test(key)) ? ABSENT : MISSING;
}

// A variable whose value the ref gives (or content fills), rather than the partial's own default.
function givenByRef(head: string, scope: Scope): boolean {
  return scope.options.given?.has(head) === true || scope.options.content?.has(head) === true;
}

// `name`, or a path into a list or an object variable (`hold.at`, `size.0`). Null, or an object its `$when`
// leaves out, anywhere on the way makes the reference absent; a variable or a path nothing answers is
// missing, so its placeholder stays for later passes. A `$when` also reads an index past the end of a list as
// absent (`pastEnd`): "is there a third step?" is a question about the list, not a name the partial lacks; so is
// "does the second step give a focus?" about a value the ref gives.
export function lookup(reference: string, scope: Scope, pastEnd = false): Found {
  const [head, ...path] = reference.split('.');

  if (!owns(scope.variables, head) || scope.chain.has(head)) return MISSING;

  noteRead(head, scope);

  const given = givenByRef(head, scope);

  let holder: PartialValue = chosen(scope.variables[head], scope, head);

  for (const key of path) {
    if (holder === null || gatedOff(holder, scope)) return ABSENT;

    const next = child(holder, key);

    if (next === undefined) return unanswered(holder, key, pastEnd, given);

    holder = chosen(next, scope, head);
  }

  return holder === null || gatedOff(holder, scope) ? ABSENT : { kind: 'value', value: holder };
}

export function unsafe(scope: Scope, name: string, where: string, hazard: string): never {
  const content = scope.options.content?.get(name);

  return refuse(
    scope,
    'partial_variable_unsafe',
    `Partial variable "${name}"${content === undefined ? '' : ` (${content})`} cannot be written into ${where}: it contains ${hazard}`,
    content === undefined
      ? 'This partial escapes its values (escape: true). Give plain text, a colour, a number or a font name there.'
      : `${content} is content: give plain text, a colour, a number or a font name there.`
  );
}

/** A value the template text written before it (`by`, a `<` or a quote) moves into a tag or an attribute. */
export function movedByTemplate(scope: Scope, name: string, by: string): never {
  const content = scope.options.content?.get(name);

  return refuse(
    scope,
    'partial_variable_unsafe',
    `Partial variable "${name}"${content === undefined ? '' : ` (${content})`} cannot be written here: the template ` +
      `value ${by} written before it (a < or a quote) moves it into a tag or an attribute`,
    `The markup is the template's: write what ${by} writes in the template text itself, not through a variable, ` +
      'so the value stays where its guard read it.'
  );
}

export function isValue(scope: Scope, name: string): boolean {
  return (
    scope.options.content?.has(name) === true ||
    (scope.options.escape === true && scope.options.given?.has(name) === true)
  );
}

export function refuseAsStructure(scope: Scope, name: string): never {
  const content = scope.options.content?.get(name);

  return refuse(
    scope,
    STRUCTURE_CODE,
    `Partial variable "${name}"${content === undefined ? '' : ` (${content})`} would be a partial ref or a section: content never supplies structure`,
    STRUCTURE_HINT
  );
}

// `slot`: where the placeholder stands, read only for a value that is written.
