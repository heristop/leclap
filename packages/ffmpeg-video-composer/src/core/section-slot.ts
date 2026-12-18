import { findLast } from './array-compat';
import { valueAtPath, type FieldValue } from './fields';
import type { ValidationError } from '../services/validation/types';

// `{ "$section": "<path>" }`: where the template lets the content give a section (a `section` field, core/fields/
// section-field.ts). The repeat walk (core/repeat.ts) replaces the slot with the value at the path, from an
// enclosing repeat scope (`entry.section`) or a declared field, as it is: the field coercion already refused
// structure, gates, placeholders and remote urls, and the section schema judges it with the rest. No value (an
// optional field, a stand-in item): no section.

type Bag = Record<string, unknown>;

const SLOT = '$section';

interface SlotScope {
  name: string;
  value: FieldValue;
}

interface SlotWalk {
  values: Record<string, FieldValue>;
  declared: ReadonlySet<string>;
  errors: ValidationError[];
}

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Whether the section is a `$section` slot. */
export function isSlot(section: Bag): boolean {
  return Object.hasOwn(section, SLOT);
}

/** The slot a gate kept (a slot whose gate is not settled yet waits for its scope), or undefined. */
export function keptSlot(outcome: { kind: string; section?: Bag }): Bag | undefined {
  return outcome.kind === 'keep' && outcome.section && isSlot(outcome.section) ? outcome.section : undefined;
}

/** Whether the sections, or an inline partial inside them, open a `$section` slot. */
export function opensSlot(sections: unknown): boolean {
  if (!Array.isArray(sections)) return false;

  return sections.some((entry) => isBag(entry) && (isSlot(entry) || opensSlot(entry.sections)));
}

/** The section the slot takes (none without a value); a slot naming nothing known is `section_slot_unknown`. */
export function slotted(entry: Bag, scopes: readonly SlotScope[], at: string, walk: SlotWalk): Bag[] {
  const name = typeof entry[SLOT] === 'string' ? entry[SLOT] : '';
  const head = name.split('.')[0];
  const scope = findLast(scopes, (candidate) => candidate.name === head);

  if (!scope && !walk.declared.has(head)) {
    const error: ValidationError = {
      path: `${at}.${SLOT}`,
      code: 'section_slot_unknown',
      message: `${SLOT} "${name}" names no repeat scope and no declared field`,
      hint: 'Name a section field: a property of the repeated item (`entry.section`) or a declared field.',
      kind: 'judgement',
    };

    walk.errors.push(error);

    return [];
  }

  const value = scope ? valueAtPath({ [head]: scope.value }, name) : valueAtPath(walk.values, name);

  return isBag(value) ? [structuredClone(value)] : [];
}
