import type { FieldValue } from './coerce';
import { valueAtPath } from './structured';
import { spendCopy, spendPlaced, spendText, spendVisit, type VariableBudget } from '../partial-budget';
import { requestBudget } from '../request-budget';

// Scoped placeholders: `{{ item.name }}` inside a repeated section takes the value at that path of the current
// item, `{{ item }}` the item itself and `{{ item.index }}` its zero-based position. A placeholder that is the
// whole string takes the typed value; inside a longer string only a scalar is interpolated, so a list or object
// is never flattened into text. A path with no value, and every other scope, stay as written for later passes.

const SCALAR = new Set(['string', 'number', 'boolean']);

/** What `{{ <scope>.<path> }}` reads: the value itself for an empty path, the position for `index`. */
export function lookup(scope: string, path: string, value: unknown, index: number | undefined): unknown {
  if (path === '') return value;

  if (path === 'index' && index !== undefined) return index;

  return valueAtPath({ [scope]: value as FieldValue }, `${scope}.${path}`);
}

interface ScopeFill {
  scope: string;
  value: unknown;
  index: number | undefined;
  /** The text budget of the expansion: what the fill copies and writes is charged to it. */
  budget: VariableBudget;
}

function fillString(text: string, fill: ScopeFill): unknown {
  const { scope, value, index, budget } = fill;
  const body = String.raw`\{\{\s*${scope}(?:\.(\w+(?:\.\w+)*))?\s*\}\}`;
  const only = new RegExp(`^${body}$`).exec(text);

  if (only) {
    const found = lookup(scope, only.at(1) ?? '', value, index);

    spendPlaced(budget, scope, found);

    return found === undefined ? text : found;
  }

  spendCopy(budget, scope, text, new RegExp(body));

  return text.replace(new RegExp(body, 'g'), (match, path: string | undefined) => {
    const found = lookup(scope, path ?? '', value, index);
    const out = SCALAR.has(typeof found) ? String(found) : match;

    spendText(budget, scope, out.length);

    return out;
  });
}

function fillNode(node: unknown, fill: ScopeFill): unknown {
  if (typeof node === 'string') return fillString(node, fill);

  spendVisit(fill.budget, fill.scope, node);

  if (Array.isArray(node)) return (node as unknown[]).map((child) => fillNode(child, fill));

  if (node === null || typeof node !== 'object') return node;

  return Object.fromEntries(
    Object.entries(node).map(([key, child]): [string, unknown] => [key, fillNode(child, fill)])
  );
}

/** Past the text budget (default: one for this call) a PartialError `partial_expansion_too_large` is thrown. */
export function fillScope<T>(
  node: T,
  scope: string,
  value: unknown,
  index?: number,
  budget: VariableBudget = requestBudget()
): T {
  return fillNode(node, { scope, value, index, budget }) as T;
}

/** The text with every placeholder of the scope that is still there replaced (a name the item has no text for). */
export function replaceScope(text: string, scope: string, replacement: string): string {
  return text.replace(new RegExp(String.raw`\{\{\s*${scope}(?:\.\w+)*\s*\}\}`, 'g'), replacement);
}

/** Whether a string (or any value inside a node) holds a placeholder of the scope. */
export function mentionsScope(node: unknown, scope: string): boolean {
  const pattern = new RegExp(String.raw`\{\{\s*${scope}(?:\.\w+)*\s*\}\}`);

  if (typeof node === 'string') return pattern.test(node);

  if (Array.isArray(node)) return (node as unknown[]).some((child) => mentionsScope(child, scope));

  if (node === null || typeof node !== 'object') return false;

  return Object.values(node).some((child) => mentionsScope(child, scope));
}
