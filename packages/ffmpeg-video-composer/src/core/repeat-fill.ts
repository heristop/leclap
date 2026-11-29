import { lookup } from './fields/scopes';
import {
  assemblesStructure,
  contentRefusal,
  markupText,
  isStructure,
  isStylesSink,
  placedContent,
  REFUSED,
  slotsOf,
  STRUCTURE_CODE,
  STRUCTURE_HINT,
  type ContentRefusal,
  writtenPieces,
  type HtmlSlot,
} from './partial-variable-guards';
import { contentVariables, withContentVariables } from './content-variables';
import { spendCopy, spendPlaced, spendText, spendVisit, type VariableBudget } from './partial-budget';
import type { ValidationError } from '../services/validation/types';

// The `{{ item.* }}` placeholders of one copy of a repeated section (core/repeat.ts). An item is content (a list
// field of the content file), never template text, so what it writes gets the guards of a scope value
// (core/scope-fill.ts) and of the field pass, at the slot it lands in:
//   - in a raw filter value (`filters[].values.<key>` but the drawn text, `filters[].value`, `filters[].type`) a
//     text with filtergraph separators is refused, also inside a list or an object placed whole there;
//   - in the `html` of a layer it is escaped, also inside a list or an object placed whole, and a placeholder
//     there is never placed whole; in a style attribute, a style element or an unquoted attribute, and in
//     `css`, a text that could rewrite the styles is refused;
//   - a text carrying a placeholder a later pass fills is refused: an item is never re-scanned;
//   - in the `variables` of a partial ref the slot is not known yet: the text is written as given and the
//     variable is marked as content (core/partial-variables.ts), so the partial guards it where it lands,
//     escaping or not, and hands the mark on to the partials it brings in.
// Drawn text keeps every character (escaped for drawtext when the command is built). Every refusal names the
// item's place in the content (`rows[1].size`).

type Bag = Record<string, unknown>;
type Path = ReadonlyArray<string | number>;

export interface ItemFill {
  /** The scope name (`item`, or the repeat's `as`). */
  scope: string;
  item: unknown;
  index: number;
  /** Where the item sits in the content (`rows[1]`). */
  at: string;
  /** Names a later pass fills (fields, scopes, `project`, repeats, variables): an item text may not carry one. */
  known: ReadonlySet<string>;
  /** The authored path of the repeated section, reported by a refusal. */
  path: string;
  /** The text budget of the whole expansion: every copy a fill makes is charged to it. */
  budget: VariableBudget;
  errors: ValidationError[];
}

const SCALAR = new Set(['string', 'number', 'boolean']);
const PLACEHOLDER = /\{\{\s*(\w+)(?:\.\w+)*\s*\}\}/g;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function printed(path: Path): string {
  return path.map((key) => (typeof key === 'number' || /^\d+$/.test(key) ? `[${key}]` : `.${key}`)).join('');
}

/** `rows[1].sides[0].label` for `{{ item.sides.0.label }}`. */
function contentPath(fill: ItemFill, sub: string): string {
  return sub === '' ? fill.at : `${fill.at}${printed(sub.split('.'))}`;
}

function refuse(fill: ItemFill, path: Path, code: string, message: string, hint: string): false {
  fill.errors.push({ path: `${fill.path}${printed(path)}`, code, message, hint, kind: 'judgement' });

  return false;
}

// Where a text lands in markup, or `variables` in the variables of a partial ref, whose slot is not known yet:
// there only structure is refused, the partial guards the rest where it lands.
type Slot = HtmlSlot | 'variables' | undefined;

function refusalAt(text: string, path: Path, slot: Slot): ContentRefusal | null {
  if (slot !== 'variables') return contentRefusal(text, path, slot);

  return isStructure(text, path) ? { structure: true } : null;
}

function refuseStructure(fill: ItemFill, path: Path, subject: string): false {
  return refuse(
    fill,
    path,
    STRUCTURE_CODE,
    `The value of "${subject}" would be a partial ref or a section: content never supplies structure`,
    STRUCTURE_HINT
  );
}

// One text of the item where it lands: false (and an error) when it may not be written there.
function allowed(text: string, path: Path, subject: string, fill: ItemFill, slot: Slot): boolean {
  const smuggled = [...text.matchAll(PLACEHOLDER)].find((match) => fill.known.has(match[1]))?.[0];

  if (smuggled !== undefined) {
    return refuse(
      fill,
      path,
      'scope_placeholder_in_value',
      `The value of "${subject}" carries the placeholder "${smuggled}"`,
      'A value is copy or a setting: write the text itself, not a placeholder.'
    );
  }

  const found = refusalAt(text, path, slot);

  if (found === null) return true;

  if (found.structure) return refuseStructure(fill, path, subject);

  return refuse(
    fill,
    path,
    'scope_unsafe_value',
    `The value of "${subject}" cannot go into ${found.where}: it carries ${found.what}`,
    'Give a plain value, or place it in a text slot.'
  );
}

// A value placed whole (core/partial-variable-guards.ts placedContent), each text named by its place in the item.
function placed(value: unknown, path: Path, subject: string, fill: ItemFill, slotted: boolean): unknown {
  const slot: Slot = slotted ? undefined : 'variables';

  return placedContent(
    value,
    path,
    (text, at) => allowed(text, at, `${subject}${printed(at.slice(path.length))}`, fill, slot),
    (at) => refuseStructure(fill, at, subject),
    { escape: slotted }
  );
}

function patternOf(fill: ItemFill): string {
  return String.raw`\{\{\s*${fill.scope}(?:\.(\w+(?:\.\w+)*))?\s*\}\}`;
}

// `slotted`: the slot is known (not the variables of a partial ref).
function fillString(text: string, path: Path, fill: ItemFill, slotted: boolean): unknown {
  const body = patternOf(fill);
  const html = slotted && path.at(-1) === 'html';
  const whole = new RegExp(`^${body}$`).exec(text);

  // In markup an item is always text: escaped, never placed whole.
  if (whole && !html) {
    const sub = whole.at(1) ?? '';
    const found = lookup(fill.scope, sub, fill.item, fill.index);

    if (found === undefined) return text;

    spendPlaced(fill.budget, fill.path, found);

    const out = placed(found, path, contentPath(fill, sub), fill, slotted);

    return out === REFUSED ? text : out;
  }

  spendCopy(fill.budget, fill.path, text, new RegExp(body));

  const slots = html ? slotsOf(text) : undefined;
  const pieces = writtenPieces();
  const out = text.replace(new RegExp(body, 'g'), (match, sub: string | undefined, offset: number) => {
    const value = itemText(match, sub ?? '', path, fill, slotted ? slots?.(offset) : 'variables');

    const content = value !== match && slotted;

    pieces.note(
      value,
      value !== match,
      content && isStylesSink(path, slots?.(offset)),
      content ? slots?.(offset) : undefined
    );

    return value;
  });

  return assembled(text, out, path, fill, pieces.joined(text, out, new RegExp(body, 'g')));
}

// What one placeholder of the item writes inside a longer text, or the placeholder itself when it may not.
function itemText(match: string, sub: string, path: Path, fill: ItemFill, slot: Slot): string {
  const found = lookup(fill.scope, sub, fill.item, fill.index);

  if (!SCALAR.has(typeof found)) return match;

  const value = String(found);

  if (!allowed(value, path, contentPath(fill, sub), fill, slot)) return match;

  const out = slot !== 'variables' && path.at(-1) === 'html' ? markupText(value) : value;

  spendText(fill.budget, fill.path, out.length);

  return out;
}

// Pieces of an item may not spell a partial ref, or a fetch or a comment in styles (`joined`), either.
function assembled(text: string, out: string, path: Path, fill: ItemFill, joined: string | null): string {
  if (joined !== null) {
    refuse(
      fill,
      path,
      'scope_unsafe_value',
      `The values of "${fill.at}" side by side make ${joined}`,
      'Give each value whole, or keep values apart in styles.'
    );

    return text;
  }

  if (!assemblesStructure(out, text, path)) return out;

  refuseStructure(fill, path, fill.at);

  return text;
}

// The variables of a partial ref that take the item, by the place of what they take in the content.
function marksOf(ref: Bag, fill: ItemFill): Map<string, string> {
  const marks = new Map(contentVariables(ref) ?? []);
  const variables = isBag(ref.variables) ? ref.variables : {};
  const pattern = new RegExp(patternOf(fill), 'g');

  for (const [key, value] of Object.entries(variables)) {
    const subs = [...JSON.stringify(value).matchAll(pattern)].map((match) => match.at(1) ?? '');
    const sub = subs.find((path) => path !== 'index' && lookup(fill.scope, path, fill.item, fill.index) !== undefined);

    if (sub !== undefined) marks.set(key, contentPath(fill, sub));
  }

  return marks;
}

// A nested repeat under the same scope name (`item` by default) shadows this one: its placeholders are its own.
function shadows(node: Bag, fill: ItemFill): boolean {
  return isBag(node.repeat) && (typeof node.repeat.as === 'string' ? node.repeat.as : 'item') === fill.scope;
}

function fillNode(node: unknown, path: Path, fill: ItemFill, slotted: boolean): unknown {
  if (typeof node === 'string') return fillString(node, path, fill, slotted);

  spendVisit(fill.budget, fill.path, node);

  if (Array.isArray(node)) return node.map((item, at) => fillNode(item, [...path, at], fill, slotted));

  if (!isBag(node) || shadows(node, fill)) return node;

  const ref = node.type === 'partial';
  const out = Object.fromEntries(
    Object.entries(node).map(([key, value]) => [
      key,
      fillNode(value, [...path, key], fill, slotted && !(ref && key === 'variables')),
    ])
  );

  return ref ? withContentVariables(out, marksOf(node, fill)) : out;
}

/** The node with the item's placeholders filled, guarded where they land; refusals go to `fill.errors`. */
export function fillItem<T>(node: T, fill: ItemFill): T {
  return fillNode(node, [], fill, true) as T;
}
