import { ELEMENT_LISTS, hasGate } from './section-when';
import { sectionElements, timeSlots } from './timing/fields';
import { parseTimeRef } from './timing/grammar';
import type { ValidationError } from '../services/validation/types';

// What an element gate (core/repeat-gate.ts gateElements) breaks elsewhere in its section: a time reference, a map
// `@name`, a track matte or an assertion target naming an element only dropped ones carried, and a raw input index
// or element position that a dropped entry shifts. Each is refused at its authored path.

type Bag = Record<string, unknown>;

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finding(path: string, code: string, message: string, extra: Partial<ValidationError> = {}) {
  return { path, code, message, kind: 'judgement', ...extra } as ValidationError;
}

export interface Dropped {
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
// colour tokens and the section-relative times. A pad written there is not a reference.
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
// `@logo` in `maps[].inputs` (MapManager.mapInputsVariables, which rewrites nothing else).
const NAME_REF = /^@([A-Za-z0-9_-]+)$/;
// The main clip (or the section background) is the first `-i`: `@video` in `maps[].inputs`.
const MAIN_CLIP = /^\[?0(?::|\]|$)/;
// An assertion target by position (services/motion-assertions.ts).
const ELEMENT_PATH = /^(kinetic|graphics|filters)\[(\d+)\]$/;

export function gatedIn(list: unknown): list is unknown[] {
  return Array.isArray(list) && list.some(hasGate);
}

// What a reference may name it by: a time reference names a graphic or a drawtext filter by its id
// (core/timing/fields.ts), a map or a track matte names an input by its name.
export function referable(key: string, entry: Bag): Pick<Dropped, 'id' | 'name'> {
  const timed = key === 'graphics' || (key === 'filters' && entry.type === 'drawtext');
  const id = timed && typeof entry.id === 'string' ? entry.id : undefined;
  const name = key === 'inputs' && typeof entry.name === 'string' ? entry.name : undefined;

  return { id, name };
}

function droppedReference(path: string, value: string, element: Dropped, hint: string): ValidationError {
  const label = element.id ?? element.name;
  const message = `"${value}" names "${label}" (${element.at}), which its $when ${JSON.stringify(element.when)} dropped`;

  return finding(path, 'when_reference_dropped', message, { hint });
}

/** The ids the element lists of a section carry. */
export function elementIds(section: Bag): Set<unknown> {
  return new Set(ELEMENT_LISTS.flatMap((key) => list(section[key]).map((element) => element.id)));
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

// The name an entry of `maps[].inputs` reads with `@name`; a map filter's text is not resolved (MapManager).
function namesIn(text: MapText): string[] {
  const match = text.label ? NAME_REF.exec(text.text) : null;

  return match ? [match[1]] : [];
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

// The targets of the section's assertions (services/motion-assertions.ts), each with its authored path.
function assertTargets(section: Bag): Array<{ path: string; target: string }> {
  return list(section.assert).flatMap((assertion, i) => {
    const visible = isBag(assertion.visibleBy) ? [[`visibleBy.target`, assertion.visibleBy.target]] : [];
    const before = Array.isArray(assertion.before)
      ? (assertion.before as unknown[]).map((target, k) => [`before[${k}]`, target])
      : [];
    const targets = [...visible, ...before, ['inFrame', assertion.inFrame]];

    return targets.flatMap(([key, target]) =>
      typeof target === 'string' ? [{ path: `assert[${i}].${key as string}`, target }] : []
    );
  });
}

// An assertion target that names an id only dropped elements carried, or an element by its position in a list
// whose gated entries may shift it (refused kept or not, as a raw input index is).
function assertFindings(authored: Bag, gated: Bag, dropped: Dropped[], at: string): ValidationError[] {
  const kept = elementIds(gated);
  const hint = 'Gate this assertion with the same $when as the element it names, or target another element.';

  return assertTargets(authored).flatMap(({ path, target }) => {
    const position = ELEMENT_PATH.exec(target);

    if (position && (ELEMENT_LISTS as readonly string[]).includes(position[1]) && gatedIn(authored[position[1]])) {
      const message = `"${target}" names an element by its position, in a list whose entries carry $when: a dropped entry shifts every position after it`;

      return [finding(`${at}.${path}`, 'when_index_ref', message, { hint: 'Target the element by its id.' })];
    }

    const element = kept.has(target) ? undefined : dropped.find((entry) => entry.id === target);

    return element ? [droppedReference(`${at}.${path}`, target, element, hint)] : [];
  });
}

export function referenceFindings(authored: Bag, gated: Bag, dropped: Dropped[], at: string): ValidationError[] {
  return [
    ...timeFindings(authored, gated, dropped, at),
    ...inputFindings(authored, gated, dropped, at),
    ...assertFindings(authored, gated, dropped, at),
  ];
}

// A section whose inputs are gated may lose one, which shifts the `-i` position of every input after it: a map
// that names an input by its raw index is refused whether this render keeps the input or not.
export function rawRefFindings(authored: Bag, at: string): ValidationError[] {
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
          { hint: rawRefHint(ref, text.label) }
        )
      );
  });
}

// What works instead of a raw index: `@name` in `maps[].inputs` (`@video` for the main clip); inside a map filter,
// where no `@name` is resolved, the pad a map produces from that input, or a gate on the whole section.
function rawRefHint(ref: string, label: boolean): string {
  if (MAIN_CLIP.test(ref)) {
    return 'The main clip is "@video" in maps[].inputs (video only: its audio has no alias, so gate the whole section instead of the input).';
  }

  if (label) return 'Reference the gated inputs, and the inputs after them, by @name.';

  return '@name is not resolved inside a map filter: route the input through maps[].inputs by @name and read the pad that map outputs, or gate the whole section instead of the input.';
}
