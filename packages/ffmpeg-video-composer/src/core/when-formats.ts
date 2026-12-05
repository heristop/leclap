// The `formats` side of the gates (core/repeat-gate.ts): a byId patch (core/formats/merge.ts) of an element its gate
// dropped on this render is left out, so the variant patches the element where it exists; so is a section patch
// (`formats.<f>.sections.<name>`) of a section a gate dropped, including the sections a gated partial ref would have
// expanded to.

import { spendBudget, variableBudget, type VariableBudget } from './partial-budget';

type Bag = Record<string, unknown>;

/** What the walk over a dropped section reads: the partials by id, and the budget each section it visits is charged. */
interface DropWalk {
  droppedIds: DroppedId[];
  registry: Record<string, Bag>;
  budget: VariableBudget;
}

/**
 * An element id a gate dropped from the section named `section`, or, with no `id`, the whole section a gate dropped
 * (renamed with its copy, see `renameDropped`).
 */
export interface DroppedId {
  section: string;
  id?: string;
}

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * The ids a copy's gates dropped go by the name the copy renders under: its own, or, for the sections of a partial,
 * theirs behind its prefix (core/partials.ts withPrefix).
 */
export function renameDropped(dropped: DroppedId[], copy: Bag): void {
  for (const entry of dropped) {
    if (copy.type === 'partial') {
      entry.section = `${typeof copy.prefix === 'string' ? copy.prefix : ''}${entry.section}`;
      continue;
    }

    if (typeof copy.name === 'string') entry.section = copy.name;
  }
}

/** The partials a dropped partial ref may name, by id (`descriptor.partials`). */
export function partialRegistry(partials: unknown): Record<string, Bag> {
  if (!Array.isArray(partials)) return {};

  return Object.fromEntries(
    partials.flatMap((partial) => (isBag(partial) && typeof partial.id === 'string' ? [[partial.id, partial]] : []))
  );
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// The sections a partial ref expands to: the registry's first, as core/partials.ts reads them, else its inline ones.
function partialSections(section: Bag, ref: string, registry: Record<string, Bag>): unknown[] {
  const source = registry[ref]?.sections ?? section.sections;

  return Array.isArray(source) ? source : [];
}

// The names the sections of `section` render under: its own, or for a partial ref the names its partial yields
// behind its prefix. The dropped section is never expanded, so each section visited here is charged to the expansion
// budget: a registry whose partials name each other many times over is refused (`partial_variables_too_large`, at
// `path`) instead of walked in full.
function renderedNames(section: Bag, walk: DropWalk, path: string, stack: string[]): string[] {
  spendBudget(walk.budget, path, 1);

  if (section.type !== 'partial') return typeof section.name === 'string' ? [section.name] : [];

  const ref = text(section.ref).trim();

  if (ref && stack.includes(ref)) return [];

  const inner = ref ? [...stack, ref] : stack;
  const names = partialSections(section, ref, walk.registry).flatMap((entry) =>
    isBag(entry) ? renderedNames(entry, walk, path, inner) : []
  );

  return names.map((name) => `${text(section.prefix)}${name}`);
}

/**
 * Logs the sections a gate dropped with `section` (authored at `path`), by the names they would have rendered under,
 * in `walk`; returns what the section leaves in its list (nothing).
 */
export function dropSection(section: Bag, walk: DropWalk, path: string): never[] {
  walk.droppedIds.push(...renderedNames(section, walk, path, []).map((name) => ({ section: name })));

  return [];
}

// The byId patch of one element list (core/formats/merge.ts), minus the ids in `lost`.
function withoutIds(patch: unknown, lost: ReadonlySet<string>): unknown {
  if (!isBag(patch) || Object.keys(patch).length !== 1 || !isBag(patch.byId)) return patch;

  const byId = Object.entries(patch.byId).filter(([id]) => !lost.has(id));

  return byId.length === Object.keys(patch.byId).length ? patch : { byId: Object.fromEntries(byId) };
}

// A section patch of a format override, its element lists without the byId patches of the ids in `lost`.
function prunedPatch(patch: unknown, lost: ReadonlySet<string>): unknown {
  if (lost.size === 0 || !isBag(patch)) return patch;

  const entries = Object.entries(patch).map(([key, value]) => [key, withoutIds(value, lost)] as const);

  return entries.every(([key, value]) => value === patch[key]) ? patch : Object.fromEntries(entries);
}

// The names a dropped section would have rendered under that no kept section renders under: gated alternatives may
// share a name (`outro` under `style=a`, `outro` under `style=b`), and the kept one keeps its patch.
function goneNames(dropped: DroppedId[], kept: () => ReadonlySet<string>): Set<string> {
  const names = dropped.flatMap((entry) => (entry.id === undefined ? [entry.section] : []));

  if (names.length === 0) return new Set();

  const rendered = kept();

  return new Set(names.filter((name) => !rendered.has(name)));
}

// One format override without the patches of dropped sections, and without the byId patches of dropped elements.
function prunedOverride(override: unknown, dropped: DroppedId[], gone: ReadonlySet<string>): unknown {
  if (!isBag(override) || !isBag(override.sections)) return override;

  const sections = override.sections;
  const entries = Object.entries(sections)
    .filter(([name]) => !gone.has(name))
    .map(([name, patch]) => {
      const lost = new Set(dropped.flatMap((entry) => (entry.section === name && entry.id ? [entry.id] : [])));

      return [name, prunedPatch(patch, lost)] as const;
    });

  return entries.length === Object.keys(sections).length && entries.every(([name, patch]) => patch === sections[name])
    ? override
    : { ...override, sections: Object.fromEntries(entries) };
}

/**
 * The names the kept `sections` render under, partial refs expanded through `registry` behind their prefix. Walked
 * on a budget of its own: the partials pass expands (and charges) these refs anyway.
 */
export function keptNames(sections: unknown, registry: Record<string, Bag>): Set<string> {
  const walk: DropWalk = { droppedIds: [], registry, budget: variableBudget() };
  const list = Array.isArray(sections) ? sections : [];

  return new Set(
    list.flatMap((section, index) => (isBag(section) ? renderedNames(section, walk, `sections[${index}]`, []) : []))
  );
}

/**
 * `formats` without the section patches of a section a gate dropped on this render (unless a kept section renders
 * under the same name, `kept`), and without the byId patches that name an element a gate dropped: the variant patches
 * what exists. A section or an id that never existed is left, and still refused by the formats pass. Untouched (same
 * object) when nothing was dropped.
 */
export function prunedFormats(
  formats: unknown,
  dropped: DroppedId[],
  kept: () => ReadonlySet<string> = () => new Set()
): unknown {
  if (dropped.length === 0 || !isBag(formats)) return formats;

  const gone = goneNames(dropped, kept);
  const pruned = Object.fromEntries(
    Object.entries(formats).map(([name, override]) => [name, prunedOverride(override, dropped, gone)])
  );

  return Object.keys(formats).every((name) => pruned[name] === formats[name]) ? formats : pruned;
}

/**
 * The descriptor with `formats` pruned as above, for what the walk dropped; its own (kept) `sections` are read
 * through the walk's partials (same object when nothing changes).
 */
export function withPrunedFormats<T extends { formats?: unknown; sections?: unknown }>(
  descriptor: T,
  walk: Pick<DropWalk, 'droppedIds' | 'registry'>
): T {
  const formats = prunedFormats(descriptor.formats, walk.droppedIds, () =>
    keptNames(descriptor.sections, walk.registry)
  );

  return formats === descriptor.formats ? descriptor : { ...descriptor, formats };
}
