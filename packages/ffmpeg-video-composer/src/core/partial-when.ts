// Small pieces of the partial variable fill (core/partial-variables.ts): the gates (`$when` leaves an object out
// unless its tests hold, `$first` keeps the first case whose `$when` holds) and the context a string is written in.

export const WHEN = '$when';
export const FIRST = '$first';

/**
 * Whether a node holds a gate anywhere: `$when` or `$first`. `seen` remembers the answer for each object walked,
 * so the shared sections a fan of refs brings in are walked once, not once per copy (keep one per request).
 */
export function mentionsWhen(node: unknown, seen: WeakMap<object, boolean> = new WeakMap()): boolean {
  if (node === null || typeof node !== 'object') return false;

  const known = seen.get(node);

  if (known !== undefined) return known;

  const children: unknown[] = Array.isArray(node) ? node : Object.values(node);
  const gated = !Array.isArray(node) && (Object.hasOwn(node, WHEN) || Object.hasOwn(node, FIRST));
  const found = gated || children.some((child) => mentionsWhen(child, seen));

  seen.set(node, found);

  return found;
}

// What `mentionsWhen` found, per owner (a budget): one expansion walks the sections a fan of shared refs brings in
// once, and a later request walks them afresh.
const gates = new WeakMap<object, WeakMap<object, boolean>>();

/** The walks `mentionsWhen` remembers for `owner` (the budget of an expansion). */
export function gatesSeen(owner: object): WeakMap<object, boolean> {
  const known = gates.get(owner);

  if (known !== undefined) return known;

  const seen = new WeakMap<object, boolean>();

  gates.set(owner, seen);

  return seen;
}

export type Context = 'text' | 'html' | 'css';

/** What a string under this key is: the markup or the styles of an html layer, or other text. */
export function contextOf(key: string, value: unknown): Context {
  if (typeof value !== 'string') return 'text';

  if (key === 'html') return 'html';

  return key === 'css' ? 'css' : 'text';
}

/** The cases of a `$first` holder, or why it is malformed: a list of cases, and nothing beside it but a `$when`. */
export function firstCases(holder: Record<string, unknown>): unknown[] | string {
  const extra = Object.keys(holder).filter((key) => key !== FIRST && key !== WHEN);

  if (!Array.isArray(holder[FIRST])) return '$first takes a list of cases';

  return extra.length === 0 ? holder[FIRST] : `$first holds its cases and a $when only, not ${extra.join(', ')}`;
}
