import { findLast } from './array-compat';
import { declaredFields, nearestKey, probeValue, valueAtPath, type FieldValue } from './fields';
import { specAtPath } from './fields/structured';
import { mentionsScope, replaceScope } from './fields/scopes';
import { fillItem, type ItemFill } from './repeat-fill';
import { gate, gateElements, gateList, pruneSections, within } from './repeat-gate';
import { dropSection, partialRegistry, renameDropped, withPrunedFormats, type DroppedId } from './when-formats';
import { RepeatSchema, type Repeat } from '../schemas/repeat.schemas';
import type { TemplateDescriptor } from '../schemas/template.schemas';
import type { FieldSpec } from '../schemas/fields.schemas';
import type { ValidationError } from '../services/validation/types';
import type { VariableBudget } from './partial-budget';
import { requestBudget } from './request-budget';
import { keptSlot, slotted } from './section-slot';

// Repeatable sections: a section carrying `repeat: { over, as? }` becomes one copy per item of the list,
// with the item's `{{ item.* }}` placeholders filled. A pre-pass of the resolver (core/expand-sections.ts), so
// validation, snapshots and the build all see the same sections. `over` names a declared list field or a
// scope of an enclosing repeat (`item.tags`); the project scope is filled later and is not available here.

type Bag = Record<string, unknown>;

interface Scope {
  name: string;
  value: FieldValue;
  /** Where the item sits in the content (`rows[1]`). */
  at: string;
  /** The copy's position: what `<scope>.index` reads. */
  index?: number;
  /** The item is, or comes from, a lenient stand-in: a gate that reads it cannot drop a branch unseen. */
  standIn?: boolean;
}

interface Walk {
  /** Every declared field's value (the section gates and the repeat lists read it). */
  values: Record<string, FieldValue>;
  /** Names of every declared field: what a section gate may name besides a repeat scope. */
  declared: ReadonlySet<string>;
  /** Variables of the enclosing inline partials, which a section gate leaves to the partial pass. */
  shadowed: ReadonlySet<string>;
  /** False inside registered partial definitions, whose `$when` is a partial variable. */
  gating: boolean;
  /** Inside an inline partial's `sections` (core/repeat-gate.ts `within`). */
  nested?: boolean;
  listNames: string[];
  rootNames: string[];
  specs: Record<string, FieldSpec>;
  lenient: boolean;
  /** Names a later pass fills: an item text carrying one of their placeholders is refused. */
  known: ReadonlySet<string>;
  budget: VariableBudget;
  errors: ValidationError[];
  /** The element ids and the sections the gates dropped, by the name each section renders under (core/repeat-gate.ts). */
  droppedIds: DroppedId[];
  /** The descriptor's partials by id: what a dropped partial ref would have expanded to. */
  registry: Record<string, Record<string, unknown>>;
}

export interface RepeatOptions {
  /** Authoring validation without values: a declared list with nothing to repeat over expands to one stand-in copy. */
  lenient?: boolean;
  /** Names a later pass fills besides the declared fields and the repeat scopes (`project`, scopes, variables). */
  known?: Iterable<string>;
  /** The text budget of the whole expansion (core/partial-budget.ts); past it a PartialError is thrown. */
  budget?: VariableBudget;
}

const DEFAULT_SCOPE = 'item';

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function repeatError(path: string, code: string, message: string, extra: Partial<ValidationError> = {}) {
  return { path, code, message, kind: 'judgement', ...extra } as ValidationError;
}

function resolveList(over: string, scopes: Scope[], walk: Walk): FieldValue | undefined {
  const head = over.split('.')[0];
  const scope = findLast(scopes, (candidate) => candidate.name === head);

  if (scope) return valueAtPath({ [head]: scope.value }, over);

  return valueAtPath(walk.values, over);
}

// Where the list sits in the content: `rows`, or `rows[1].tags` for `item.tags` inside a repeat over rows.
function listPath(over: string, scopes: Scope[]): string {
  const [head, ...rest] = over.split('.');
  const scope = findLast(scopes, (candidate) => candidate.name === head);
  const keys = rest.map((key) => (/^\d+$/.test(key) ? `[${key}]` : `.${key}`)).join('');

  return `${scope ? scope.at : head}${keys}`;
}

function unknownList(over: string, path: string, walk: Walk): ValidationError {
  const suggestion = nearestKey(over, walk.listNames);

  return repeatError(path, 'repeat_unknown_list', `repeat.over "${over}" is not a declared list field`, {
    hint: suggestion
      ? `Did you mean "${suggestion}"?`
      : `Declare "${over}" as a list in global.fields, or repeat over one of: ${walk.listNames.join(', ') || 'none declared'}.`,
    ...(suggestion === undefined ? {} : { suggestion }),
  });
}

function emptyList(over: string, path: string): ValidationError {
  return repeatError(path, 'repeat_empty', `repeat.over "${over}" has no items, so the section would render nothing`, {
    hint: `Give "${over}" at least one item (a value or a default).`,
  });
}

type Resolved = { kind: 'items'; items: FieldValue[]; standIn: boolean } | { kind: 'error'; error: ValidationError };

// One item shaped like the list's, for validating a template on its own (no values, no default): the
// stand-ins of the numeric, time, colour and enum slots, so `duration: "{{ item.seconds }}"` stays a number.
// Text-like properties are left out and keep their placeholder, which a text slot accepts as it is; a text-like
// item is no value at all (undefined), so `{{ item }}` keeps its placeholder too, and a list of them has one.
function standInOf(spec: FieldSpec): FieldValue | undefined {
  if (spec.type === 'list') return [standInOf(spec.items as FieldSpec)] as FieldValue[];

  if (spec.type === 'object') {
    const entries = Object.entries(spec.properties ?? {}).map(([key, property]) => [key, standInOf(property)] as const);

    return Object.fromEntries(entries.filter((entry): entry is [string, FieldValue] => entry[1] !== undefined));
  }

  return probeValue({ name: 'item', ...spec }) ?? undefined;
}

function standIn(over: string, walk: Walk): FieldValue {
  const [head, ...rest] = over.split('.');
  const spec = specAtPath(walk.specs[head], rest);
  const listed = spec?.type === 'list' ? spec.items : undefined;

  return listed ? (standInOf(listed) as FieldValue) : {};
}

// Nothing to repeat over (an empty list, or a declared one with no value): validating without content, one
// stand-in item; else repeat_empty.
function missing(list: string, over: string, walk: Walk): Resolved {
  return walk.lenient
    ? { kind: 'items', items: [standIn(list, walk)], standIn: true }
    : { kind: 'error', error: emptyList(list, over) };
}

function itemsOf(repeat: Repeat, scopes: Scope[], path: string, walk: Walk): Resolved {
  const over = `${path}.repeat.over`;
  const found = resolveList(repeat.over, scopes, walk);
  const first = repeat.over.split('.')[0];
  const derived = scopes.some((scope) => scope.name === first && scope.standIn === true);

  if (Array.isArray(found)) {
    return found.length === 0 ? missing(repeat.over, over, walk) : { kind: 'items', items: found, standIn: derived };
  }

  const head = repeat.over.split('.')[0];
  const enclosing = scopes.some((scope) => scope.name === head) || walk.rootNames.includes(head);
  const declared = walk.listNames.includes(repeat.over) || (head !== repeat.over && enclosing);

  if (found === undefined && declared) return missing(repeat.over, over, walk);

  return { kind: 'error', error: unknownList(repeat.over, over, walk) };
}

function strip(section: Bag): Bag {
  const { repeat: _repeat, ...rest } = section;

  return rest;
}

// The name a copy goes by: the authored one suffixed with the index, unless it already holds an item placeholder.
function suffixed(value: unknown, scope: string, index: number, fallback = ''): string {
  const text = typeof value === 'string' && value !== '' ? value : fallback;

  return mentionsScope(value, scope) ? text : `${text}_${index}`;
}

function copyOf(section: Bag, fill: ItemFill, scopes: Scope[], walk: Walk, standIn: boolean): Bag {
  const { scope, index } = fill;
  const inner = [...scopes, { name: scope, value: fill.item as FieldValue, at: fill.at, index, standIn }];
  const errors = walk.errors.length;
  const ids = walk.droppedIds.length;
  // Gated before any placeholder is filled, as the sections of an inline partial copy are.
  const base = gateElements(pruneSections(strip(section), inner, fill.path, walk), inner, fill.path, walk);

  // A gate finding is at the authored path, shared by every copy: its message names the item, as a fill refusal does.
  for (const error of walk.errors.slice(errors)) error.message = `${error.message} (item ${fill.at})`;

  const copy = namedCopy(section, base, fill, scope, index);

  renameDropped(walk.droppedIds.slice(ids), copy);

  return copy;
}

function namedCopy(section: Bag, base: Bag, fill: ItemFill, scope: string, index: number): Bag {
  if (section.type === 'partial') {
    const authored = typeof section.prefix === 'string' ? section.prefix : '';
    const fallback = typeof section.ref === 'string' && section.ref.trim() !== '' ? section.ref.trim() : 'partial';
    const prefix = authored === '' ? `${fallback}_${index}` : suffixed(authored, scope, index);

    return settled(fillItem({ ...base, prefix }, fill), 'prefix', scope, index);
  }

  if (typeof section.name !== 'string') return fillItem(base, fill);

  return settled(fillItem({ ...base, name: suffixed(section.name, scope, index) }, fill), 'name', scope, index);
}

// A name placeholder the item has no text for (a stand-in item, a missing value) takes the index, so the copy
// still goes by a valid name of its own.
function settled(copy: Bag, key: 'name' | 'prefix', scope: string, index: number): Bag {
  const label = copy[key];

  return typeof label === 'string' && mentionsScope(label, scope)
    ? { ...copy, [key]: replaceScope(label, scope, String(index)) }
    : copy;
}

function labelOf(copy: Bag): unknown {
  return copy.type === 'partial' ? copy.prefix : copy.name;
}

function duplicate(copies: Bag[]): string | undefined {
  const seen = new Set<unknown>();

  return copies.map(labelOf).find((label) => {
    if (seen.has(label)) return true;

    seen.add(label);

    return false;
  }) as string | undefined;
}

function expandOne(section: Bag, scopes: Scope[], path: string, walk: Walk): Bag[] | null {
  const parsed = RepeatSchema.safeParse(section.repeat);

  if (!parsed.success) {
    walk.errors.push(
      repeatError(
        `${path}.repeat`,
        'repeat_invalid',
        `repeat is not valid: ${parsed.error.issues[0]?.message ?? 'bad shape'}`
      )
    );

    return [];
  }

  const resolved = itemsOf(parsed.data, scopes, path, walk);

  if (resolved.kind === 'error') {
    walk.errors.push(resolved.error);

    return [];
  }

  const scope = parsed.data.as ?? DEFAULT_SCOPE;
  const list = listPath(parsed.data.over, scopes);
  const before = walk.errors.length;
  const fills = resolved.items.map((item, index): ItemFill => ({
    scope,
    item,
    index,
    at: `${list}[${index}]`,
    known: walk.known,
    path,
    budget: walk.budget,
    errors: walk.errors,
  }));
  const copies = fills.map((fill) => copyOf(section, fill, scopes, walk, resolved.standIn));

  if (walk.errors.length > before) return [];

  const clash = duplicate(copies);

  if (clash !== undefined) {
    walk.errors.push(
      repeatError(`${path}.repeat`, 'repeat_duplicate_name', `Two copies of the section are both named "${clash}"`, {
        hint: 'Put a distinguishing `{{ item.* }}` value in the section name, or drop it to get the index suffix.',
      })
    );

    return [];
  }

  return copies.flatMap((copy, index) =>
    walkSections(
      [copy],
      [...scopes, { name: scope, value: resolved.items[index], at: fills[index].at, index, standIn: resolved.standIn }],
      path,
      walk,
      'copy'
    )
  );
}

// The holder with `inner` as its sections, or the holder itself when the walk changed nothing.
function withSections(holder: Bag, inner: Bag[]): Bag {
  const before = holder.sections as unknown[];

  return inner.length === before.length && inner.every((section, index) => section === before[index])
    ? holder
    : { ...holder, sections: inner };
}

// Sections of one list, in order. Inline partial `sections` are walked too, so a repeat inside one expands.
function walkSections(
  sections: unknown[],
  scopes: Scope[],
  path: string,
  walk: Walk,
  kind: 'top' | 'inline' | 'copy' = 'inline'
): Bag[] {
  return sections.flatMap((authored, index): Bag[] => {
    const at = kind === 'copy' ? path : `${path}[${index}]`;

    if (!isBag(authored)) return [authored as Bag];

    const outcome = gate(authored, scopes, at, kind === 'top', walk);

    if (outcome.kind === 'drop') return dropSection(authored, walk, at);

    const slot = keptSlot(outcome);

    if (slot) return slotted(slot, scopes, at, walk);

    const entry = outcome.kind === 'keep' ? outcome.section : authored;

    if (entry.repeat !== undefined) return expandOne(entry, scopes, at, walk) ?? [entry];

    const gated = gateElements(entry, scopes, at, walk);

    if (gated.type === 'partial' && Array.isArray(gated.sections)) {
      const ids = walk.droppedIds.length;
      const inner = walkSections(gated.sections, scopes, `${at}.sections`, within(gated, walk));

      renameDropped(walk.droppedIds.slice(ids), gated);

      return [withSections(gated, inner)];
    }

    return [gated];
  });
}

// `global.animations` with their gates settled, against the declared fields alone (no repeat scope reaches them).
function gatedGlobal(global: TemplateDescriptor['global'], walk: Walk): unknown {
  if (!isBag(global)) return global;

  const animations = gateList(global.animations, [], 'global.animations', walk, { top: true });

  return animations === global.animations ? global : { ...global, animations };
}

function walkOf(descriptor: TemplateDescriptor, values: Record<string, FieldValue>, options: RepeatOptions): Walk {
  const structured = declaredFields(descriptor.global).filter(
    (field) => field.type === 'list' || field.type === 'object'
  );

  return {
    values,
    declared: new Set(declaredFields(descriptor.global).map((field) => field.name)),
    shadowed: new Set(),
    gating: true,
    listNames: structured.filter((field) => field.type === 'list').map((field) => field.name),
    rootNames: structured.map((field) => field.name),
    specs: Object.fromEntries(structured.map((field) => [field.name, field])),
    lenient: options.lenient ?? false,
    known: new Set([...(options.known ?? []), ...declaredFields(descriptor.global).map((field) => field.name)]),
    budget: options.budget ?? requestBudget(),
    errors: [],
    droppedIds: [],
    registry: partialRegistry(descriptor.partials),
  };
}

/**
 * The descriptor with every `repeat` section replaced by its copies, and the findings of the expansion
 * (`repeat_unknown_list`, `repeat_empty`, `repeat_duplicate_name`, `repeat_invalid`). A section that cannot
 * be repeated is dropped from the result; `errors` says why. A descriptor without `repeat` is returned as is.
 */
export function expandRepeats(
  descriptor: TemplateDescriptor,
  values: Record<string, FieldValue>,
  options: RepeatOptions = {}
): { descriptor: TemplateDescriptor; errors: ValidationError[] } {
  const walk = walkOf(descriptor, values, options);
  const authored = Array.isArray(descriptor.sections) ? (descriptor.sections as unknown[]) : [];
  const sections = walkSections(authored, [], 'sections', walk, 'top');
  const global = gatedGlobal(descriptor.global, walk);
  const definitions = { ...walk, gating: false };
  const partials = Array.isArray(descriptor.partials) ? descriptor.partials : [];
  const expandedPartials = partials.map((partial, at) =>
    isBag(partial) && Array.isArray(partial.sections)
      ? withSections(partial, walkSections(partial.sections, [], `partials[${at}].sections`, definitions))
      : partial
  );
  const changed =
    global !== descriptor.global ||
    sections.length !== authored.length ||
    sections.some((section, index) => section !== authored[index]) ||
    expandedPartials.some((partial, index) => partial !== partials[index]);

  // Dropping an element rebuilds its section, so a pruned `formats` only ever comes with changed sections.
  if (!changed) return { descriptor, errors: walk.errors };

  return {
    descriptor: withPrunedFormats(
      {
        ...descriptor,
        ...(global !== descriptor.global && { global: global as TemplateDescriptor['global'] }),
        sections: sections as unknown as TemplateDescriptor['sections'],
        ...(partials.length > 0 && { partials: expandedPartials as unknown as TemplateDescriptor['partials'] }),
      },
      walk
    ),
    errors: walk.errors,
  };
}

/** A build refused because a repeat could not expand (`code` is the finding code, `path` where it is authored). */
export class RepeatError extends Error {
  constructor(
    readonly code: string,
    readonly path: string,
    message: string
  ) {
    super(`${path}: ${message} (${code})`);
    this.name = 'RepeatError';
  }
}
