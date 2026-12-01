import { PartialError } from './partial-error';
import { spendText, spendVisit, type VariableBudget } from './partial-budget';
import { requestBudget } from './request-budget';

// Merged scopes (`global.scopes`): one named value a template reads as `{{ <scope>.<path> }}`, built from three
// layers, the later winning key by key: the template's `defaults`, the project block that backs the scope
// (`project: "evidence"` reads `ProjectConfig.project.evidence`, the house style of `leclap.config.json`), then
// the values of the render (the content file). Objects merge, lists replace, and `null` switches a key off.
//
// `defaults` may name the project (`"{{ project.brand.logo }}"`: the value, or null when the project has none)
// and gate an object on a path of the merged scope (`"$when": "watermark.url"`: null unless that path has a
// value; `"poster.style=player"` compares its value, a leading `!` negates); a gated object may also name a path of
// the merged scope itself (`"{{ cards.logoBeat.audio }}"`), filled once the layers merged. `{ "$first": [ … ] }`
// takes the first case whose gate opens (null when none does). Inside a longer string of the template's own
// defaults, a placeholder of the merged scope (`"color: {{ poster.player.ink }}"`) is written with a template
// value (filled in turn) or, for a value the project or the content set, becomes `{{ <scope>.<path> }}` so the
// scope fill writes it under the guard of the sink it lands in (core/scope-fill.ts); a path with no scalar value is
// left as written. `$first`, `$when` and these placeholders are template text: content carrying a `$first` or a
// `$when` key is refused (core/scope-fill.ts contentGateIssue). The scope is filled into partial ref variables before the partials expand (core/prefill.ts), then
// into the rest of the descriptor, where a whole-string placeholder with no value, or null, drops its key.

type Bag = Record<string, unknown>;

export type Scopes = Readonly<Record<string, unknown>>;

const WHEN = '$when';
const FIRST = '$first';
const TEST = /^(!?)(\w+(?:\.\w+)*)(?:=(.+))?$/;
const MAX_EMBED_DEPTH = 4;
const REFERENCE = String.raw`\w+(?:\.\w+)*`;
const WHOLE = new RegExp(String.raw`^\{\{\s*(${REFERENCE})\s*\}\}$`);
const PLACEHOLDER = new RegExp(String.raw`\{\{\s*(${REFERENCE})\s*\}\}`, 'g');
const SCALAR = new Set(['string', 'number', 'boolean']);

type Reference = [string[], string];

export function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function owns(holder: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(holder, key);
}

function child(holder: unknown, key: string): unknown {
  if (Array.isArray(holder)) return /^\d+$/.test(key) ? (holder as unknown[])[Number(key)] : undefined;

  return isBag(holder) && owns(holder, key) ? holder[key] : undefined;
}

/** The value at a dotted path: undefined when nothing is there, null when the path runs into a null. */
export function scopeValue(scopes: Scopes, reference: string): unknown {
  let holder: unknown = scopes;

  for (const key of reference.split('.')) {
    if (holder === null) return null;

    holder = child(holder, key);

    if (holder === undefined) return undefined;
  }

  return holder;
}

/** `over` laid on `base`: objects merge key by key, anything else (a list, a scalar, null) replaces. */
export function mergeScope(base: unknown, over: unknown): unknown {
  if (over === undefined) return base;

  if (!isBag(base) || !isBag(over)) return over;

  const merged: Bag = { ...base };

  for (const [key, value] of Object.entries(over)) {
    merged[key] = mergeScope(owns(base, key) ? base[key] : undefined, value);
  }

  return merged;
}

// The project values a template's defaults name: a whole-string placeholder takes the value (null when the
// project has none); inside a longer string a scalar is written and anything else is left out.
function withProject(node: unknown, project: Bag): unknown {
  if (typeof node === 'string') {
    const whole = WHOLE.exec(node);

    if (whole?.[1].split('.')[0] === 'project') return scopeValue({ project }, whole[1]) ?? null;

    return node.replace(PLACEHOLDER, (match, reference: string) => {
      if (reference.split('.')[0] !== 'project') return match;

      const found = scopeValue({ project }, reference);

      return SCALAR.has(typeof found) ? String(found) : '';
    });
  }

  if (Array.isArray(node)) return (node as unknown[]).map((item) => withProject(item, project));

  if (!isBag(node)) return node;

  return Object.fromEntries(Object.entries(node).map(([key, value]) => [key, withProject(value, project)]));
}

function gateNames(holder: Bag): string[] {
  const when = holder[WHEN];

  return (Array.isArray(when) ? when : [when]).filter((name): name is string => typeof name === 'string');
}

// One test of a gate: the path has a value (not null, not false, not an empty text), equal to `=value` when given; `!` negates.
function holds(test: string, root: unknown): boolean {
  const [, not, name, expected] = TEST.exec(test) ?? ['', '', test, undefined];
  const found = scopeValue(root as Scopes, name);
  const present = found !== undefined && found !== null && found !== false && found !== '';
  const scalar =
    typeof found === 'string' || typeof found === 'number' || typeof found === 'boolean' ? String(found) : undefined;
  const equal = expected === undefined || scalar === expected;

  return (present && equal) !== (not === '!');
}

interface Gating {
  root: unknown;
  /** The whole-string self-references the gated objects and the chosen cases write, at their place once gated. */
  refs: Reference[];
}

// `$when` on an object of the merged value: null unless every test holds; `$first`: the first case that opens, with
// what the project or the render wrote at that path laid over it. A whole-string placeholder inside a gated object
// or a chosen case (`"{{ cards.logoBeat.audio }}"`) is a path of the merged scope itself, filled once the layers
// merged (filledReferences).
function gated(node: unknown, gating: Gating, at: string[] = [], inGate = false): unknown {
  if (typeof node === 'string') return noted(node, at, inGate, gating);

  if (Array.isArray(node)) {
    return (node as unknown[]).map((item, index) => gated(item, gating, [...at, `${index}`], inGate));
  }

  if (!isBag(node)) return node;

  if (owns(node, WHEN) && !gateNames(node).every((test) => holds(test, gating.root))) return null;

  if (Array.isArray(node[FIRST])) return firstCase(node, gating, at);

  const gate = inGate || owns(node, WHEN);

  return Object.fromEntries(
    Object.entries(node)
      .filter(([key]) => key !== WHEN)
      .map(([key, value]) => [key, gated(value, gating, [...at, key], gate)])
  );
}

function noted(text: string, at: string[], inGate: boolean, gating: Gating): string {
  const whole = WHOLE.exec(text);

  if (inGate && whole !== null && whole[1].split('.')[0] !== 'project') gating.refs.push([at, text]);

  return text;
}

function firstCase(node: Bag, gating: Gating, at: string[]): unknown {
  const { [FIRST]: cases, [WHEN]: _when, ...rest } = node;

  for (const item of cases as unknown[]) {
    const refs: Reference[] = [];
    const picked = gated(item, { ...gating, refs }, at, true);

    if (picked !== null) {
      gating.refs.push(...refs);

      return mergeScope(picked, gated(rest, gating, at));
    }
  }

  return null;
}

function declaredScopes(descriptor: unknown): Record<string, Bag> {
  const global = isBag(descriptor) ? descriptor.global : undefined;
  const scopes = isBag(global) ? global.scopes : undefined;

  if (!isBag(scopes)) return {};

  return Object.fromEntries(Object.entries(scopes).filter((entry): entry is [string, Bag] => isBag(entry[1])));
}

/** The project block each declared scope is backed by (`{ evidence: 'evidence' }`). */
export function scopeBlocks(descriptor: unknown): Record<string, string> {
  const entries = Object.entries(declaredScopes(descriptor)).flatMap(([name, scope]): Array<[string, string]> =>
    typeof scope.project === 'string' ? [[name, scope.project]] : []
  );

  return Object.fromEntries(entries);
}

// A path the project or the content set is not copied into template text: it becomes `{{ <scope>.<path> }}`, which the
// scope fill writes where it lands, under the guard of that sink (core/scope-fill.ts). The references are filled in
// rounds: one that reads a path still holding a placeholder of its own (an object declared later) waits for it; one
// that only ever reads its own placeholders back is a loop, refused rather than written as a placeholder.
function filledReferences(scope: unknown, references: Reference[], origin: Origin): unknown {
  let pending = references.filter(([at]) => scopeValue(origin.content as Scopes, at.join('.')) === undefined);

  while (pending.length > 0) {
    const waiting = pending;
    const left = waiting.filter((reference) => !filledOne(scope, reference, waiting, origin));

    if (left.length === waiting.length) throw referenceLoop(origin.name, left[0]);

    pending = left;
  }

  // A list item with no value is dropped once every reference is filled, so the indices held meanwhile stay right.
  for (const [list, index] of [...origin.dropped].sort((a, b) => b[1] - a[1])) list.splice(index, 1);

  return scope;
}

interface Origin {
  name: string;
  content: unknown;
  /** The list items left with no value: dropped at the end. */
  dropped: Array<[unknown[], number]>;
}

function related(one: string, other: string): boolean {
  return one === other || one.startsWith(`${other}.`) || other.startsWith(`${one}.`);
}

// Fills one reference; false while the path it reads still holds an unfilled placeholder (its own included).
function filledOne(scope: unknown, [at, placeholder]: Reference, pending: Reference[], origin: Origin) {
  const holder = scopeValue(scope as Scopes, at.slice(0, -1).join('.'));
  const key = at.at(-1) as string;

  if (typeof holder !== 'object' || holder === null || (holder as Bag)[key] !== placeholder) return true;

  const reference = (WHOLE.exec(placeholder) as RegExpExecArray)[1];

  if (pending.some(([other]) => related(other.join('.'), reference))) return false;

  const found = scopeValue(scope as Scopes, reference);

  if (found === undefined || found === null) {
    dropKey(holder, key, origin);

    return true;
  }

  (holder as Bag)[key] =
    scopeValue(origin.content as Scopes, reference) === undefined ? found : `{{ ${origin.name}.${reference} }}`;

  return true;
}

// A list keeps its length while references are filled: a dropped item is null until the end, then removed.
function dropKey(holder: object, key: string, origin: Origin): void {
  if (Array.isArray(holder)) {
    (holder as unknown[])[Number(key)] = null;
    origin.dropped.push([holder as unknown[], Number(key)]);

    return;
  }

  delete (holder as Bag)[key];
}

function referenceLoop(scope: string, [at, placeholder]: Reference): PartialError {
  return new PartialError(
    `global.scopes.${scope}.defaults.${at.join('.')}`,
    'scope_reference_loop',
    `The scope default "${placeholder}" reads a path that only ever reads it back, so it has no value to write`,
    'Give one path of the loop a value of its own (a default, the project file or the content).'
  );
}

interface Embed {
  scope: string;
  root: unknown;
  given: unknown;
  at: string[];
  /** The request's budget: a self-reference names a value, and its copies are charged where they are written. */
  budget: VariableBudget;
  /** The text a placeholder fills to at a depth: the same for every place that names it, so it is made once. */
  memo: Map<string, string | undefined>;
}

// What a placeholder inside a template string becomes: a template value, filled in turn, or the scope's own
// placeholder for a value content set, which the scope fill writes where it lands, guarded.
function embeddedValue(reference: string, embed: Embed, depth: number): string | undefined {
  const key = `${depth}:${reference}`;

  if (!embed.memo.has(key)) embed.memo.set(key, freshValue(reference, embed, depth));

  return embed.memo.get(key);
}

function freshValue(reference: string, embed: Embed, depth: number): string | undefined {
  const found = scopeValue(embed.root as Scopes, reference);

  if (!SCALAR.has(typeof found)) return undefined;

  if (scopeValue(embed.given as Scopes, reference) !== undefined) return `{{ ${embed.scope}.${reference} }}`;

  return typeof found === 'string' ? fillText(found, embed, depth + 1) : String(found);
}

function fillText(text: string, embed: Embed, depth: number): string {
  if (depth > MAX_EMBED_DEPTH || WHOLE.test(text)) return text;

  // Each piece is charged as it is made, so a text that copies itself many times is refused before it is built.
  return text.replace(PLACEHOLDER, (match, reference: string) => {
    const piece = reference.split('.')[0] === 'project' ? match : (embeddedValue(reference, embed, depth) ?? match);

    spendText(embed.budget, `global.scopes.${embed.scope}.defaults`, piece.length);

    return piece;
  });
}

// The template's own strings of a merged scope, with the scalars they name written in (see the top of the file).
function embedded(node: unknown, embed: Embed): unknown {
  const path = `global.scopes.${embed.scope}.defaults`;

  if (typeof node === 'string') {
    const out = scopeValue(embed.given as Scopes, embed.at.join('.')) === undefined ? fillText(node, embed, 0) : node;

    spendText(embed.budget, path, out.length);

    return out;
  }

  spendVisit(embed.budget, path, node);

  if (Array.isArray(node)) {
    return (node as unknown[]).map((item, index) => embedded(item, { ...embed, at: [...embed.at, String(index)] }));
  }

  if (!isBag(node)) return node;

  return Object.fromEntries(
    Object.entries(node).map(([key, value]) => [key, embedded(value, { ...embed, at: [...embed.at, key] })])
  );
}

// The layers of one scope: the merged value before its gates (`root`), and its content layer (the project block,
// the render's values and the project the defaults name, at their place once the cases are chosen).
function layers(scope: Bag, values: Bag, project: Bag): { root: unknown; content: unknown } {
  const raw = isBag(scope.defaults) ? scope.defaults : {};
  const block = typeof scope.project === 'string' ? project[scope.project] : undefined;
  const given = mergeScope(isBag(block) ? block : undefined, values);
  const root = mergeScope(withProject(raw, project), given);
  const parts = projectParts(gated(raw, { root, refs: [] }), project);

  return { root, content: mergeScope(parts, given) };
}

/** Every scope `global.scopes` declares, merged: defaults, then the project block, then the render's values. */
export function mergedScopes(descriptor: unknown, values: Bag = {}, project: Bag = {}): Record<string, unknown> {
  const budget = requestBudget();
  const entries = Object.entries(declaredScopes(descriptor)).map(([name, scope]): [string, unknown] => {
    const { root, content } = layers(scope, values, project);
    const gating: Gating = { root, refs: [] };
    const filled = filledReferences(gated(root, gating), gating.refs, { name, content, dropped: [] });

    return [name, embedded(filled, { scope: name, root: filled, given: content, at: [], budget, memo: new Map() })];
  });

  return Object.fromEntries(entries);
}

// The parts of the defaults the project fills (`"{{ project.brand.logo }}"`): content, not template text.
function projectParts(node: unknown, project: Bag): unknown {
  if (typeof node === 'string') {
    const filled = withProject(node, project);

    return filled === node ? undefined : filled;
  }

  if (Array.isArray(node)) {
    const parts = (node as unknown[]).map((item) => projectParts(item, project));

    return parts.some((part) => part !== undefined) ? parts : undefined;
  }

  if (!isBag(node)) return undefined;

  const entries = Object.entries(node)
    .map(([key, value]) => [key, projectParts(value, project)] as const)
    .filter(([, value]) => value !== undefined);

  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

/**
 * The content layer of every scope: what the project block, the render's values and the project names in the
 * defaults put there, without the template's own defaults. A path with a value here came from content (R21).
 */
export function contentScopes(descriptor: unknown, values: Bag = {}, project: Bag = {}): Record<string, unknown> {
  const entries = Object.entries(declaredScopes(descriptor)).map(([name, scope]): [string, unknown] => [
    name,
    layers(scope, values, project).content,
  ]);

  return Object.fromEntries(entries);
}

export {
  registerScopeBlock,
  registerScopeRule,
  scopeBlockSchema,
  scopeRule,
  type ScopeBlockIssue,
  type ScopeBlockSchema,
  type ScopeRule,
  type ScopeRuleFinding,
} from './scope-registry';
