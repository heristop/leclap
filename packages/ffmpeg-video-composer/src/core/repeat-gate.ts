import { findLast } from './array-compat';
import { nearestKey, valueAtPath, type FieldValue } from './fields';
import { lookup as scopeValue } from './fields/scopes';
import { hasGate, sectionGate, withoutGate, type GateLookup, type GateResult } from './section-when';
import type { ValidationError } from '../services/validation/types';

// The `$when` of a section inside the repeat walk (core/repeat.ts): which names it reads, and what becomes of a
// section whose gate holds, fails or names something this pass does not know.

type Bag = Record<string, unknown>;

export interface GateScope {
  name: string;
  value: FieldValue;
  /** The copy's position, which `<scope>.index` reads as a placeholder does (core/fields/scopes.ts). */
  index?: number;
  /** The item is, or comes from, a lenient stand-in. */
  standIn?: boolean;
}

export interface GateWalk {
  /** Every declared field's value. */
  values: Record<string, FieldValue>;
  /** Names of every declared field: what a gate may name besides a repeat scope. */
  declared: ReadonlySet<string>;
  /** Variables of the enclosing inline partials: a gate naming one is theirs, left to the partial pass. */
  shadowed: ReadonlySet<string>;
  /** False inside registered partial definitions, whose `$when` is a partial variable. */
  gating: boolean;
  lenient: boolean;
  errors: ValidationError[];
}

export type Gated = { kind: 'keep'; section: Bag } | { kind: 'drop' } | { kind: 'leave' };

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finding(path: string, code: string, message: string, extra: Partial<ValidationError> = {}) {
  return { path, code, message, kind: 'judgement', ...extra } as ValidationError;
}

// The `$when` of a section against the repeat scopes in reach (innermost first), then the declared fields.
function evaluate(section: Bag, scopes: GateScope[], walk: GateWalk): { result: GateResult; unknown?: string } {
  const seen: { standIn: boolean; unknown?: string } = { standIn: false };

  function lookup(name: string): ReturnType<GateLookup> {
    const head = name.split('.')[0];
    const scope = findLast(scopes, (candidate) => candidate.name === head);

    if (scope) {
      seen.standIn = seen.standIn || scope.standIn === true;

      return { kind: 'value', value: scopeValue(head, name.slice(head.length + 1), scope.value, scope.index) };
    }

    // A variable of an enclosing inline partial outranks a field of its name, as in core/prefill.ts.
    if (walk.shadowed.has(head) || !walk.declared.has(head)) {
      seen.unknown = seen.unknown ?? name;

      return { kind: 'unknown' };
    }

    const value = valueAtPath(walk.values, name);

    seen.standIn = seen.standIn || value === undefined;

    return { kind: 'value', value };
  }

  const result = sectionGate(section, lookup);

  // Validating without content, a gate that read a stand-in (or a field with no value yet) keeps both branches.
  return { result: walk.lenient && seen.standIn && result === 'drop' ? 'keep' : result, unknown: seen.unknown };
}

function unknownName(at: string, name: string | undefined, walk: GateWalk): ValidationError {
  const names = [...walk.declared];
  const suggestion = name === undefined ? undefined : nearestKey(name, names);

  return finding(`${at}.$when`, 'section_when_unknown', `$when names "${name}", which is not a declared field`, {
    hint: suggestion
      ? `Did you mean "${suggestion}"?`
      : `Declare "${name}" in global.fields, or gate on one of: ${names.join(', ') || 'none declared'}.`,
    ...(suggestion === undefined ? {} : { suggestion }),
  });
}

/**
 * What the gate of `section` makes of it: kept (without its `$when`), dropped, or left as written for the partial
 * pass (a name nothing here knows, below the top level). On the top level an unknown name is reported and drops.
 */
export function gate(section: Bag, scopes: GateScope[], at: string, top: boolean, walk: GateWalk): Gated {
  if (!walk.gating || !hasGate(section)) return { kind: 'keep', section };

  const { result, unknown } = evaluate(section, scopes, walk);

  if (typeof result === 'object') {
    walk.errors.push(finding(`${at}.$when`, 'section_when_invalid', result.error));

    return { kind: 'drop' };
  }

  if (result === 'keep') return { kind: 'keep', section: withoutGate(section) };

  if (result === 'drop') return { kind: 'drop' };

  if (!top) return { kind: 'leave' };

  walk.errors.push(unknownName(at, unknown, walk));

  return { kind: 'drop' };
}

/**
 * The sections of an inline partial copy, gated against its own item before any placeholder is filled: a pruned
 * branch never meets `{{ item.sides.1.capture }}` of an item that has no second side. A section with its own
 * `repeat` is left to the walk (its scope may shadow this one).
 */
export function pruneSections(node: Bag, scopes: GateScope[], at: string, walk: GateWalk): Bag {
  if (!walk.gating || node.type !== 'partial' || !Array.isArray(node.sections)) return node;

  const inner = within(node, walk);
  const kept = (node.sections as unknown[]).flatMap((entry, index): unknown[] => {
    if (!isBag(entry)) return [entry];

    const here = `${at}.sections[${index}]`;
    const outcome = gate(entry, scopes, here, false, inner);

    if (outcome.kind === 'drop') return [];

    const section = outcome.kind === 'keep' ? outcome.section : entry;

    return [section.repeat === undefined ? pruneSections(section, scopes, here, inner) : section];
  });

  return { ...node, sections: kept };
}

/** The walk inside a partial's `sections`: its own variables shadow the declared fields of their names. */
export function within<W extends GateWalk>(partial: Bag, walk: W): W {
  const names = isBag(partial.variables) ? Object.keys(partial.variables) : [];

  return names.length === 0 ? walk : { ...walk, shadowed: new Set([...walk.shadowed, ...names]) };
}
