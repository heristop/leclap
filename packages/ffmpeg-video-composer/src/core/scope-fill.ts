import {
  assemblesStructure,
  contentRefusal,
  isStylesSink,
  markupText,
  placedContent,
  REFUSED,
  slotsOf,
  STRUCTURE_CODE,
  STRUCTURE_HINT,
  writtenPieces,
  type HtmlSlot,
} from './partial-variable-guards';
import { isBag, scopeValue, type Scopes } from './scopes';
import { spendCopy, spendPlaced, spendText, spendVisit, type VariableBudget } from './partial-budget';
import { requestBudget } from './request-budget';

// The merged scopes (core/scopes.ts) written into the descriptor once the partials have expanded: every
// `{{ <scope>.<path> }}` outside the scope declarations and the partial registry. A whole-string placeholder
// takes the typed value, and its key is dropped when the value is null or missing; inside a longer string a
// scalar is written.
//
// A scope's top layer is the render's own values, so what is written here is copy or a setting, never template
// text, and it goes through the sink table every content fill shares (core/partial-variable-guards.ts):
//   - in the `html` of a layer it is escaped, whole, inside text or inside a value placed whole;
//   - in a raw filter value, `css`, a style attribute or element and an unquoted attribute, a text that could
//     break out is refused, also inside a list or an object placed there;
//   - it never supplies structure: a section, a partial ref, a `type` of `partial` (also assembled) is refused;
//   - a text carrying a placeholder a later pass would fill is refused: a value is never re-scanned.

type Bag = Record<string, unknown>;
type Path = ReadonlyArray<string | number>;

export type ScopeIssueCode =
  | 'scope_unresolved'
  | 'scope_unsafe_value'
  | 'scope_placeholder_in_value'
  | 'scope_reference_loop'
  | typeof STRUCTURE_CODE;

export interface ScopeIssue {
  path: string;
  code: ScopeIssueCode;
  message: string;
  hint: string;
}

const REFERENCE = String.raw`\w+(?:\.\w+)*`;
const WHOLE = new RegExp(String.raw`^\{\{\s*(${REFERENCE})\s*\}\}$`);
const PLACEHOLDER = new RegExp(String.raw`\{\{\s*(${REFERENCE})\s*\}\}`, 'g');
const HAS_PLACEHOLDER = new RegExp(PLACEHOLDER.source);
const SCALAR = new Set(['string', 'number', 'boolean']);
const DROP = Symbol('drop');

interface Fill {
  scopes: Scopes;
  /** The content layer of the scopes (core/scopes.ts contentScopes): a path with no value there is the template's. */
  content: Scopes;
  /** The names a later pass fills: the scopes, `project` and the declared fields. */
  known: ReadonlySet<string>;
  /** The text budget of the whole expansion: every text the fill copies is charged to it. */
  budget: VariableBudget;
  issues: ScopeIssue[];
  /** The whole-string references being placed: one that names itself again on the way is a loop. */
  placing: ReadonlySet<string>;
}

function owns(holder: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(holder, key);
}

function headOf(reference: string): string {
  return reference.split('.')[0];
}

function printed(path: Path): string {
  return path.reduce<string>((text, key) => {
    if (typeof key === 'number') return `${text}[${key}]`;

    return text === '' ? key : `${text}.${key}`;
  }, '');
}

const REPORTS: Record<ScopeIssueCode, (subject: string) => Pick<ScopeIssue, 'message' | 'hint'>> = {
  scope_unresolved: (placeholder) => ({
    message: `Placeholder "${placeholder}" has no value to write inside the text`,
    hint: 'Give it a value (content, project file or a scope default).',
  }),
  scope_unsafe_value: (subject) => ({
    message: `The value of ${subject}`,
    hint: 'Give a plain value, or place it in a text slot.',
  }),
  content_structure: (placeholder) => ({
    message: `The value of "${placeholder}" would be a partial ref or a section: content never supplies structure`,
    hint: STRUCTURE_HINT,
  }),
  scope_reference_loop: (placeholder) => ({
    message: `The scope default "${placeholder}" reads a path that only ever reads it back, so it has no value to write`,
    hint: 'Give one path of the loop a value of its own (a default, the project file or the content).',
  }),
  scope_placeholder_in_value: (placeholder) => ({
    message: `The value written here carries the placeholder "${placeholder}"`,
    hint: 'A value is copy or a setting: write the text itself, not a placeholder.',
  }),
};

function report(fill: Fill, code: ScopeIssueCode, path: Path, subject: string): void {
  fill.issues.push({ path: printed(path), code, ...REPORTS[code](subject) });
}

function carried(text: string, fill: Fill): string | undefined {
  return [...text.matchAll(PLACEHOLDER)].find((match) => fill.known.has(headOf(match[1])))?.[0];
}

// One text of a value, where it lands: false (and an issue) when it may not be written there.
function textAllowed(text: string, path: Path, placeholder: string, fill: Fill, slot?: () => HtmlSlot): boolean {
  const smuggled = carried(text, fill);

  if (smuggled !== undefined) {
    report(fill, 'scope_placeholder_in_value', path, smuggled);

    return false;
  }

  const refusal = contentRefusal(text, path, slot?.());

  if (refusal === null) return true;

  if (refusal.structure) report(fill, STRUCTURE_CODE, path, placeholder);

  if (!refusal.structure) {
    report(
      fill,
      'scope_unsafe_value',
      path,
      `"${placeholder}" cannot go into ${refusal.where}: it carries ${refusal.what}`
    );
  }

  return false;
}

// A value placed whole: refused as structure, each text checked where it lands and escaped under `html`. What
// the template's own defaults wrote (no value in the content layer) goes in as written.
function placed(value: unknown, path: Path, reference: string, fill: Fill): unknown {
  const placeholder = `{{ ${reference} }}`;

  function fromContent(at: Path): boolean {
    return scopeValue(fill.content, [reference, ...at.slice(path.length)].join('.')) !== undefined;
  }

  // The template's own strings of the value write the content placeholders the merge left in them, guarded.
  const filled = templateStrings(value, path, fill, (at) => !fromContent(at));

  if (!fromContent(path)) return filled;

  return placedContent(
    filled,
    path,
    (text, at) => textAllowed(text, at, placeholder, fill),
    (at) => {
      report(fill, STRUCTURE_CODE, at, placeholder);
    },
    { template: (at) => !fromContent(at) }
  );
}

// The template's own strings of a placed value, with the scope placeholders the merge left in them written where
// they land: a content value under the guard of its sink, a typed value placed whole.
function templateStrings(value: unknown, path: Path, fill: Fill, own: (at: Path) => boolean): unknown {
  if (typeof value === 'string') {
    const pending = own(path) && HAS_PLACEHOLDER.test(value);

    return pending ? fillString(value, path, fill) : value;
  }

  if (Array.isArray(value)) {
    return (value as unknown[])
      .map((item, at) => templateStrings(item, [...path, at], fill, own))
      .filter((item) => item !== DROP);
  }

  if (!isBag(value)) return value;

  const entries = Object.entries(value).map(([key, item]): [string, unknown] => [
    key,
    templateStrings(item, [...path, key], fill, own),
  ]);

  return Object.fromEntries(entries.filter(([, item]) => item !== DROP));
}

const GATES = new Set(['$first', '$when']);

/**
 * `content_structure` for a `$first` or a `$when` key in the content layer of a scope (the project block, the render's
 * values): cases and gates are template text, so content never chooses which piece of the template is written.
 */
export function contentGateIssue(content: Scopes, path: Path = []): ScopeIssue | undefined {
  if (Array.isArray(content)) {
    return (content as unknown[]).map((item, at) => contentGateIssue(item as Scopes, [...path, at])).find(Boolean);
  }

  if (!isBag(content)) return undefined;

  for (const [key, value] of Object.entries(content)) {
    if (GATES.has(key)) {
      return {
        path: printed([...path, key]),
        code: STRUCTURE_CODE,
        message: `"${key}" is template text: content never chooses a case or a gate of the template`,
        hint: STRUCTURE_HINT,
      };
    }

    const found = contentGateIssue(value as Scopes, [...path, key]);

    if (found) return found;
  }

  return undefined;
}

function isHtml(path: Path): boolean {
  return path.at(-1) === 'html';
}

interface Landing {
  /** Where the placeholder stands in markup, read only for a value that is written. */
  slot?: () => HtmlSlot;
  depth?: number;
}

function written(match: string, reference: string, path: Path, fill: Fill, landing: Landing = {}): string {
  const { slot, depth = 0 } = landing;

  if (!owns(fill.scopes, headOf(reference))) return match;

  const found = scopeValue(fill.scopes, reference);

  if (!SCALAR.has(typeof found)) {
    report(fill, 'scope_unresolved', path, match);

    return match;
  }

  const text = String(found);

  // A string of the template's own defaults writes the scope placeholders it holds where it lands, each guarded.
  if (scopeValue(fill.content, reference) === undefined && HAS_PLACEHOLDER.test(text) && depth < MAX_DEPTH) {
    return templateText(text, path, fill, slot, depth + 1);
  }

  if (!textAllowed(text, path, match, fill, slot)) return match;

  return isHtml(path) ? markupText(text) : text;
}

const MAX_DEPTH = 4;

// Template text written inside text: its own characters as text (escaped in markup), its placeholders written.
function templateText(text: string, path: Path, fill: Fill, slot: Landing['slot'], depth: number): string {
  let out = '';
  let last = 0;

  for (const match of text.matchAll(PLACEHOLDER)) {
    const literal = text.slice(last, match.index);

    out += isHtml(path) ? markupText(literal) : literal;
    out += written(match[0], match[1], path, fill, { slot, depth });
    last = match.index + match[0].length;
  }

  const rest = text.slice(last);

  return out + (isHtml(path) ? markupText(rest) : rest);
}

function fillString(text: string, path: Path, fill: Fill): unknown {
  const whole = WHOLE.exec(text);

  // In markup a value is always text: escaped, never placed whole.
  if (!whole || !owns(fill.scopes, headOf(whole[1])) || isHtml(path)) return filledText(text, path, fill);

  const found = scopeValue(fill.scopes, whole[1]) ?? DROP;

  if (found === DROP) return found;

  if (fill.placing.has(whole[1])) {
    report(fill, 'scope_reference_loop', path, text);

    return text;
  }

  spendPlaced(fill.budget, printed(path), found);

  const out = placed(found, path, whole[1], { ...fill, placing: new Set(fill.placing).add(whole[1]) });

  return out === REFUSED ? text : out;
}

function filledText(text: string, path: Path, fill: Fill): string {
  spendCopy(fill.budget, printed(path), text, HAS_PLACEHOLDER);

  const slots = isHtml(path) ? slotsOf(text) : undefined;
  const pieces = writtenPieces();
  const out = text.replace(PLACEHOLDER, (match, reference: string, offset: number) => {
    const value = written(match, reference, path, fill, { slot: slots && (() => slots(offset)) });
    const content = value !== match && scopeValue(fill.content, reference) !== undefined;

    pieces.note(value, content, content && isStylesSink(path, slots?.(offset)), content ? slots?.(offset) : undefined);
    spendText(fill.budget, printed(path), value.length);

    return value;
  });
  const joined = pieces.joined(text, out, PLACEHOLDER);

  // Pieces of a value may not spell a partial ref, or a fetch or a comment in styles, either.
  if (joined !== null) {
    report(fill, 'scope_unsafe_value', path, `placeholders side by side: together they make ${joined}`);

    return text;
  }

  if (!assemblesStructure(out, text, path)) return out;

  report(fill, STRUCTURE_CODE, path, text);

  return text;
}

function fillNode(node: unknown, path: Path, fill: Fill): unknown {
  if (typeof node === 'string') return fillString(node, path, fill);

  spendVisit(fill.budget, 'scopes', node);

  if (Array.isArray(node)) {
    return (node as unknown[]).map((item, at) => fillNode(item, [...path, at], fill)).filter((item) => item !== DROP);
  }

  if (!isBag(node)) return node;

  const entries = Object.entries(node).map(([key, value]): [string, unknown] => [
    key,
    fillNode(value, [...path, key], fill),
  ]);

  return Object.fromEntries(entries.filter(([, value]) => value !== DROP));
}

/**
 * The descriptor with every `{{ <scope>.* }}` outside the scope declarations and the partial registry filled.
 * `known` names what a later pass fills (the scopes, `project`, the declared fields). `issues` holds what could
 * not be written: `scope_unresolved`, `scope_unsafe_value`, `scope_placeholder_in_value`.
 */
export function fillScopes<T>(
  descriptor: T,
  scopes: Scopes,
  known: ReadonlySet<string> = new Set(Object.keys(scopes)),
  content: Scopes = scopes,
  budget: VariableBudget = requestBudget()
): { descriptor: T; issues: ScopeIssue[] } {
  if (!isBag(descriptor) || Object.keys(scopes).length === 0) return { descriptor, issues: [] };

  const fill: Fill = { scopes, content, known, budget, issues: [], placing: new Set() };
  const { global, partials, ...rest } = descriptor;
  const { scopes: declared, ...settings } = isBag(global) ? global : {};
  const filled = fillNode(rest, [], fill) as Bag;
  const filledGlobal = fillNode(settings, ['global'], fill) as Bag;

  return {
    descriptor: {
      ...(global !== undefined && { global: { ...filledGlobal, ...(declared !== undefined && { scopes: declared }) } }),
      ...(partials !== undefined && { partials }),
      ...filled,
    } as T,
    issues: fill.issues,
  };
}
