// `$when` on a template section: keep it only when every test holds. The tests are the ones of a partial's
// gates (core/scopes.ts): `name` (has a value), `!name`, `name=value`. Which names resolve is the caller's
// business (core/repeat.ts: repeat scopes, then the declared fields); this module only evaluates one gate.

type Bag = Record<string, unknown>;

export type GateLookup = (name: string) => { kind: 'value'; value: unknown } | { kind: 'unknown' };

export type GateResult = 'keep' | 'drop' | 'unresolved' | { error: string };

const WHEN = '$when';
const TEST = /^(!?)(\w+(?:\.\w+)*)(?:=(.+))?$/;

/** The element lists of a section whose entries may carry a `$when` of their own (core/repeat-gate.ts `gateElements`). */
export const ELEMENT_LISTS = ['graphics', 'inputs', 'filters'] as const;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function testsOf(gate: unknown): string[] | undefined {
  const tests = typeof gate === 'string' ? [gate] : gate;

  if (!Array.isArray(tests) || tests.length === 0) return undefined;

  return tests.every((test) => typeof test === 'string') ? tests : undefined;
}

function holds(not: boolean, found: unknown, expected: string | undefined): boolean {
  const present = found !== undefined && found !== null && found !== false && found !== '';
  const scalar =
    typeof found === 'string' || typeof found === 'number' || typeof found === 'boolean' ? String(found) : undefined;
  const equal = expected === undefined || scalar === expected;

  return (present && equal) !== not;
}

/** Whether the section has a `$when` at all. */
export function hasGate(section: unknown): boolean {
  return isBag(section) && section[WHEN] !== undefined;
}

/** True when a list of sections, or the inline partials inside it, carries a `$when`. */
export function gatesSections(sections: unknown): boolean {
  if (!Array.isArray(sections)) return false;

  return sections.some((entry) => hasGate(entry) || (isBag(entry) && gatesSections(entry.sections)));
}

function anyGate(list: unknown): boolean {
  return Array.isArray(list) && list.some(hasGate);
}

/** True when an element (graphics, inputs, filters) of a section in the list, or of an inline partial's, carries a `$when`. */
export function gatesElements(sections: unknown): boolean {
  if (!Array.isArray(sections)) return false;

  return sections.some(
    (entry) => isBag(entry) && (ELEMENT_LISTS.some((key) => anyGate(entry[key])) || gatesElements(entry.sections))
  );
}

/** True when an entry of the list (`global.animations`) carries a `$when`. */
export function gatesEntries(list: unknown): boolean {
  return anyGate(list);
}

/** One test of a `$when`: `name` (has a value), `!name`, or `name=value`. */
export interface WhenTest {
  not: boolean;
  name: string;
  expected?: string;
}

function parseTest(test: string): WhenTest | undefined {
  const match = TEST.exec(test);

  return match ? { not: match[1] === '!', name: match[2], expected: match[3] } : undefined;
}

/** The tests of a `$when` value (one test or a list); undefined when the gate is empty or any test is malformed. */
export function whenTests(gate: unknown): WhenTest[] | undefined {
  const tests = testsOf(gate);
  const parsed = tests?.map(parseTest);

  return parsed?.every((test): test is WhenTest => test !== undefined) ? parsed : undefined;
}

/** The head names (before the first `.`) a `$when` value reads; malformed tests are skipped (reported elsewhere). */
export function gateHeads(gate: unknown): string[] {
  const tests = testsOf(gate) ?? [];

  return tests.flatMap((test) => {
    const parsed = parseTest(test);

    return parsed ? [parsed.name.split('.')[0]] : [];
  });
}

/** Evaluates the `$when` of one section (absent: keep). `unresolved`: a test names something the lookup does not know. */
export function sectionGate(section: Bag, lookup: GateLookup): GateResult {
  const gate = section[WHEN];

  if (gate === undefined) return 'keep';

  const tests = testsOf(gate);

  if (!tests) return { error: '$when must be a test or a non-empty list of tests' };

  const parsed = whenTests(gate);

  if (!parsed) {
    const bad = tests.find((test) => parseTest(test) === undefined);

    return { error: `$when test "${bad}" is not name, !name or name=value` };
  }

  const found = parsed.map((test) => ({ test, result: lookup(test.name) }));

  if (found.some((entry) => entry.result.kind === 'unknown')) return 'unresolved';

  const open = found.every((entry) =>
    entry.result.kind === 'value' ? holds(entry.test.not, entry.result.value, entry.test.expected) : false
  );

  return open ? 'keep' : 'drop';
}

/** The section minus `$when`. */
export function withoutGate(section: Bag): Bag {
  const { [WHEN]: _when, ...rest } = section;

  return rest;
}
