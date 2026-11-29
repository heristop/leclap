import { PartialError } from './partial-error';

// The budget of one request (a validation, a render, a CLI command, an MCP tool call; core/request-budget.ts):
// shared by every pass that expands or fills the template, so no pass, and no repetition of one, multiplies it.

/** What typed variables have cost so far: shared by every ref of one expansion, so refs cannot multiply it. */
export interface VariableBudget {
  nodes: number;
  chars: number;
  /** Characters every placeholder wrote, text variables included. */
  text: number;
  /** Nodes (objects, arrays and their entries) the fills visited and rebuilt. */
  visited: number;
}

/** Values typed variables may expand into (and `$when` checks, and sections refs expand into), per expansion. */
export const MAX_EXPANDED_NODES = 200_000;
/** Characters typed variables may write or land, per expansion. Text variables alone are not counted. */
export const MAX_WRITTEN_CHARS = 4_000_000;
/**
 * Characters placeholders may write per expansion, text variables included: a ceiling on the output, so
 * nested refs that each repeat their parent's text cannot reach gigabytes.
 */
export const MAX_EXPANDED_TEXT = 64_000_000;
/**
 * Nodes per request: every node of the sections an expansion splices in (once per splice, so shared refs count each
 * copy) and every node a fill visits. Shared refs hand back the same sections, which costs no text, but every later
 * pass (the schema, the rules, the advisories, a compile) walks each copy.
 */
export const MAX_VISITED_NODES = 2_000_000;

export function variableBudget(): VariableBudget {
  return { nodes: 0, chars: 0, text: 0, visited: 0 };
}

/**
 * The budget of one expansion inside a request: its own typed-value count (values and characters typed variables
 * expand into), the request's text and nodes. A command that expands many templates is bounded by the request's
 * caps, while each template keeps the typed budget it had alone.
 */
export function expansionBudget(request: VariableBudget): VariableBudget {
  return {
    nodes: 0,
    chars: 0,
    get text() {
      return request.text;
    },
    set text(value: number) {
      request.text = value;
    },
    get visited() {
      return request.visited;
    },
    set visited(value: number) {
      request.visited = value;
    },
  };
}

/** Charge the budget; past it the expansion is refused at `path`. */
export function spendBudget(budget: VariableBudget, path: string, nodes: number, chars = 0): void {
  budget.nodes += nodes;
  budget.chars += chars;

  if (budget.nodes <= MAX_EXPANDED_NODES && budget.chars <= MAX_WRITTEN_CHARS) return;

  throw new PartialError(
    path,
    'partial_variables_too_large',
    `Partials expand past ${MAX_EXPANDED_NODES} values or ${MAX_WRITTEN_CHARS} characters`,
    'A variable or a partial that names another more than once multiplies at every level: flatten them.'
  );
}

/**
 * Charge what a fill writes; past the ceiling the expansion is refused before the text is built. Every pass of one
 * expansion (repeat, prefill, partials, merged scopes) charges the same budget.
 *
 * The count is conservative on purpose: a text placed whole is charged at every place although the string is
 * shared, and a text handed down nested refs is charged at every level. Serialising the descriptor materialises
 * every copy anyway, and only multi-megabyte inputs come near the ceiling. Do not "fix" it into an exact count.
 */
export function spendText(budget: VariableBudget, path: string, chars: number): void {
  budget.text += chars;

  if (budget.text <= MAX_EXPANDED_TEXT) return;

  throw new PartialError(
    path,
    'partial_expansion_too_large',
    `Partials, repeats and scopes expand past ${MAX_EXPANDED_TEXT} characters of text`,
    'A partial, a repeat or a scope that copies a long text at every ref, item or place multiplies it: shorten it.'
  );
}

/**
 * Charge a text a fill is about to copy: `String.replace` builds a new string holding all of it, so the literal
 * around a placeholder costs its full length at every copy. A text `pattern` (not global) does not match is
 * shared, not copied, and costs nothing.
 */
export function spendCopy(budget: VariableBudget, path: string, text: string, pattern: RegExp): void {
  if (pattern.test(text)) spendText(budget, path, text.length);
}

// What a value costs once serialised, however deep: every string and key, and at least one character for each
// scalar, separator and bracket, so a structure of numbers, nulls or empty containers is not free.
function textLength(value: unknown): number {
  if (typeof value === 'string') return value.length + 2;

  if (Array.isArray(value)) return value.reduce((sum: number, item: unknown) => sum + 1 + textLength(item), 2);

  if (value === null || typeof value !== 'object') return Math.max(1, String(value).length);

  return Object.entries(value).reduce((sum, [key, item]) => sum + key.length + 4 + textLength(item), 2);
}

/**
 * Charge a value placed whole (a text, a list or an object): the string is shared, not copied, but every place
 * serialises it in full, so a structured value written into many placeholders costs every string it holds.
 */
export function spendPlaced(budget: VariableBudget, path: string, value: unknown): void {
  spendText(budget, path, textLength(value));
}

/** The text, charged to the budget before it is written. */
export function charged(budget: VariableBudget, path: string, text: string): string {
  spendText(budget, path, text.length);

  return text;
}

/** What `run` returns, or the PartialError it threw (any other error is thrown on). */
export function withinBudget<T>(run: () => T): T | PartialError {
  try {
    return run();
  } catch (error) {
    if (error instanceof PartialError) return error;

    throw error;
  }
}

/**
 * Charge a node a fill visits and rebuilds: one for an object or an array, plus one per entry. A shared-ref fan
 * costs no text, but every fill rebuilds each copy of its sections node by node.
 */
export function spendVisit(budget: VariableBudget, path: string, node: unknown): void {
  if (node === null || typeof node !== 'object') return;

  spendNodes(budget, path, 1 + (Array.isArray(node) ? node.length : Object.keys(node).length));
}

// The nodes of a value (each object or array, plus one per entry), memoised by identity: the sections shared refs
// splice in are the same objects, so counting every copy costs one walk of what was authored.
const counted = new WeakMap<object, number>();

function nodeCount(value: unknown): number {
  if (value === null || typeof value !== 'object') return 0;

  const known = counted.get(value);

  if (known !== undefined) return known;

  const children = Array.isArray(value) ? (value as unknown[]) : Object.values(value);
  const count = children.reduce((sum: number, child) => sum + nodeCount(child), 1 + children.length);

  counted.set(value, count);

  return count;
}

/** Charge every node of the sections an expansion splices into its output, once per copy. */
export function spendSpliced(budget: VariableBudget, path: string, sections: readonly unknown[]): void {
  spendNodes(
    budget,
    path,
    sections.reduce((sum: number, section) => sum + nodeCount(section), 0)
  );
}

function spendNodes(budget: VariableBudget, path: string, count: number): void {
  budget.visited += count;

  if (budget.visited <= MAX_VISITED_NODES) return;

  throw new PartialError(
    path,
    'partial_expansion_too_large',
    `Partials, repeats and scopes expand past ${MAX_VISITED_NODES} nodes`,
    'Shared partial refs repeat every node of their sections in the output: shorten the sections or the refs.'
  );
}
