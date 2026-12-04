import { findLast } from './array-compat';
import { nearestKey, valueAtPath, type FieldValue } from './fields';
import { lookup as scopeValue } from './fields/scopes';
import { ELEMENT_LISTS, hasGate, sectionGate, withoutGate, type GateLookup, type GateResult } from './section-when';
import { sectionElements, timeSlots } from './timing/fields';
import { parseTimeRef } from './timing/grammar';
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
  /** Inside an inline partial's `sections`: an element gate naming something unknown is left to the partial pass. */
  nested?: boolean;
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

    if (section.repeat !== undefined) return [section];

    return [pruneSections(gateElements(section, scopes, here, inner), scopes, here, inner)];
  });

  return { ...node, sections: kept };
}

/** The walk inside a partial's `sections`: its own variables shadow the declared fields of their names. */
export function within<W extends GateWalk>(partial: Bag, walk: W): W {
  const names = isBag(partial.variables) ? Object.keys(partial.variables) : [];

  return {
    ...walk,
    nested: true,
    shadowed: names.length === 0 ? walk.shadowed : new Set([...walk.shadowed, ...names]),
  };
}

// The `$when` of the elements of a section (graphics, inputs, filters) and of `global.animations`: the gate of a
// section, read against the same scopes and fields, with the element's path in its findings. A time reference
// naming an element its gate dropped is refused here, at the authored path, rather than later as an unknown id at
// an index the pruning shifted.

interface Dropped {
  /** Where the element is authored in its section (`graphics[1]`). */
  at: string;
  /** The id a time reference names it by (a graphic, a drawtext filter). */
  id?: string;
  /** The name a map or a track matte names it by (an input). */
  name?: string;
  when: unknown;
}

/** A string of a section's maps that may name an input: an entry of `maps[].inputs`, a value of a map filter. */
interface MapText {
  path: string;
  text: string;
  /** An entry of `maps[].inputs`: the whole string is one label. */
  label: boolean;
}

// `2`, `2:v`, `2:0`, `2:V`, `2:m:language:eng`: any label that starts with an input's position in the `-i` list,
// as MapManager passes it through (assertSafePadLabel).
const RAW_LABEL = /^\d+(?::\S*)?$/;
const RAW_PAD = /\[\d+(?::[^\]]*)?\]/g;
// Keys of a map filter's `values` that FormatterManager does not write as raw graph text: drawn copy, a font file,
// colour tokens and the section-relative times. A pad or an `@name` written there is not a reference.
const NON_GRAPH_KEYS = new Set([
  'text',
  'textExpr',
  'fontfile',
  'boxcolor',
  'fontcolor',
  'shadowcolor',
  'bordercolor',
  'color',
  'c',
  'duration',
  'd',
  'start_time',
  'st',
]);
// `@logo` (MapManager.mapInputsVariables): not part of a longer word such as a colour's `white@0.5`.
const NAME_REF = /(?<![\w@])@([A-Za-z0-9_-]+)/g;

function gatedIn(list: unknown): list is unknown[] {
  return Array.isArray(list) && list.some(hasGate);
}

// What a reference may name it by: a time reference names a graphic or a drawtext filter by its id
// (core/timing/fields.ts), a map or a track matte names an input by its name.
function referable(key: string, entry: Bag): Pick<Dropped, 'id' | 'name'> {
  const timed = key === 'graphics' || (key === 'filters' && entry.type === 'drawtext');
  const id = timed && typeof entry.id === 'string' ? entry.id : undefined;
  const name = key === 'inputs' && typeof entry.name === 'string' ? entry.name : undefined;

  return { id, name };
}

/** Where a list of elements sits: on the top level or not, and, for a section's list, its key and the dropped log. */
export interface ListPlace {
  top: boolean;
  key?: string;
  dropped?: Dropped[];
}

/**
 * The entries of `list` whose gate holds (without their `$when`), those naming something unknown below the top
 * level as written; the dropped ones are appended to `place.dropped`. `at` is the list's path (`global.animations`).
 */
export function gateList(list: unknown, scopes: GateScope[], at: string, walk: GateWalk, place: ListPlace): unknown {
  if (!walk.gating || !gatedIn(list)) return list;

  const { top, key = '', dropped = [] } = place;

  return list.flatMap((entry, index): unknown[] => {
    if (!isBag(entry) || !hasGate(entry)) return [entry];

    const outcome = gate(entry, scopes, `${at}[${index}]`, top, walk);

    if (outcome.kind === 'leave') return [entry];

    if (outcome.kind === 'keep') return [outcome.section];

    dropped.push({ at: `${key}[${index}]`, ...referable(key, entry), when: entry.$when });

    return [];
  });
}

function droppedReference(path: string, value: string, element: Dropped, hint: string): ValidationError {
  const label = element.id ?? element.name;
  const message = `"${value}" names "${label}" (${element.at}), which its $when ${JSON.stringify(element.when)} dropped`;

  return finding(path, 'when_reference_dropped', message, { hint });
}

function list(value: unknown): Bag[] {
  return Array.isArray(value) ? value.map((entry) => (isBag(entry) ? entry : {})) : [];
}

// The strings of a map filter that reach the graph as written (`value`, `values.<key>` but NON_GRAPH_KEYS).
function filterTexts(filter: Bag, path: string): MapText[] {
  const value = typeof filter.value === 'string' ? [{ path: `${path}.value`, text: filter.value, label: false }] : [];
  const values = Object.entries(isBag(filter.values) ? filter.values : {}).flatMap(([key, text]) =>
    typeof text === 'string' && !NON_GRAPH_KEYS.has(key) ? [{ path: `${path}.values.${key}`, text, label: false }] : []
  );

  return [...value, ...values];
}

function mapTexts(section: Bag): MapText[] {
  return list(section.maps).flatMap((map, j) => {
    const inputs = Array.isArray(map.inputs) ? (map.inputs as unknown[]) : [];
    const labels = inputs.flatMap((text, k) =>
      typeof text === 'string' ? [{ path: `maps[${j}].inputs[${k}]`, text, label: true }] : []
    );

    return [...labels, ...list(map.filters).flatMap((filter, k) => filterTexts(filter, `maps[${j}].filters[${k}]`))];
  });
}

// The names a map string reads with `@name`.
function namesIn(text: MapText): string[] {
  return [...text.text.matchAll(NAME_REF)].map((match) => match[1]);
}

// The track matte an `options` names, if any.
function matteOf(options: unknown, path: string): Array<{ path: string; name: string }> {
  const layer = isBag(options) && isBag(options.mask) ? options.mask.layer : undefined;

  return typeof layer === 'string' ? [{ path: `${path}.mask.layer`, name: layer }] : [];
}

// The track mattes of the section and of its kept inputs (services/mask-validation.ts): each names an input.
function matteLayers(section: Bag, dropped: Dropped[]): Array<{ path: string; name: string }> {
  const inputs = list(section.inputs).flatMap((input, j) =>
    dropped.some((element) => element.at === `inputs[${j}]`) ? [] : matteOf(input.options, `inputs[${j}].options`)
  );

  return [...matteOf(section.options, 'options'), ...inputs];
}

// Every time field of the kept elements that names an id only dropped elements carried.
function timeFindings(authored: Bag, gated: Bag, dropped: Dropped[], at: string): ValidationError[] {
  const named = dropped.filter((element) => element.id !== undefined);

  if (named.length === 0) return [];

  const kept = new Set(sectionElements(gated).map((element) => element.id));
  const hint = 'Gate this element with the same $when as the one it names, or use seconds.';

  return timeSlots(authored).flatMap((slot) => {
    const own = dropped.some((element) => slot.path.startsWith(`${element.at}.`));
    const ref = own ? null : parseTimeRef(slot.value);
    const element = ref?.kind === 'element' && !kept.has(ref.id) ? named.find((e) => e.id === ref.id) : undefined;

    return element ? [droppedReference(`${at}.${slot.path}`, slot.value, element, hint)] : [];
  });
}

// Every map `@name` and track matte that names an input only dropped inputs carried.
function inputFindings(authored: Bag, gated: Bag, dropped: Dropped[], at: string): ValidationError[] {
  const kept = new Set(list(gated.inputs).map((input) => input.name));

  function gone(name: string): Dropped | undefined {
    return kept.has(name) ? undefined : dropped.find((element) => element.name === name);
  }

  const hint = 'Gate this map or layer with the same $when as the input it names.';
  const maps = mapTexts(authored).flatMap((text) =>
    namesIn(text).flatMap((name) => {
      const element = gone(name);

      return element ? [droppedReference(`${at}.${text.path}`, `@${name}`, element, hint)] : [];
    })
  );
  const mattes = matteLayers(authored, dropped).flatMap((layer) => {
    const element = gone(layer.name);

    return element ? [droppedReference(`${at}.${layer.path}`, layer.name, element, hint)] : [];
  });

  return [...maps, ...mattes];
}

function referenceFindings(authored: Bag, gated: Bag, dropped: Dropped[], at: string): ValidationError[] {
  return [...timeFindings(authored, gated, dropped, at), ...inputFindings(authored, gated, dropped, at)];
}

// A section whose inputs are gated may lose one, which shifts the `-i` position of every input after it: a map
// that names an input by its raw index is refused whether this render keeps the input or not.
function rawRefFindings(authored: Bag, at: string): ValidationError[] {
  if (!gatedIn(authored.inputs)) return [];

  return mapTexts(authored).flatMap((text) => {
    const raw = text.label ? [text.text].filter((label) => RAW_LABEL.test(label)) : (text.text.match(RAW_PAD) ?? []);

    return raw
      .slice(0, 1)
      .map((ref) =>
        finding(
          `${at}.${text.path}`,
          'when_input_raw_ref',
          `"${ref}" names an input by its raw index, in a section whose inputs carry $when: a dropped input shifts every index after it`,
          { hint: 'Reference the gated inputs, and the inputs after them, by @name.' }
        )
      );
  });
}

/**
 * The section with every gated element settled: kept without its `$when`, dropped, or (inside an inline partial,
 * naming something unknown) left for the partial pass. A section with no gated element is returned as is.
 */
export function gateElements(section: Bag, scopes: GateScope[], at: string, walk: GateWalk): Bag {
  if (!walk.gating || !ELEMENT_LISTS.some((key) => gatedIn(section[key]))) return section;

  const top = walk.nested !== true;
  const dropped: Dropped[] = [];
  const gated: Bag = { ...section };

  for (const key of ELEMENT_LISTS.filter((name) => gatedIn(section[name]))) {
    gated[key] = gateList(section[key], scopes, `${at}.${key}`, walk, { top, key, dropped });
  }

  // Once per section: a copy whose first gating reports a finding is abandoned (core/repeat.ts copyOf), so the
  // walk never gates it a second time.
  walk.errors.push(...rawRefFindings(section, at), ...referenceFindings(section, gated, dropped, at));

  return gated;
}
