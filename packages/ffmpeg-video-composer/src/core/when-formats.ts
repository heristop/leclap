// The `formats` side of the element gates (core/repeat-gate.ts): a byId patch (core/formats/merge.ts) of an element
// its gate dropped on this render is left out, so the variant patches the element where it exists.

type Bag = Record<string, unknown>;

/** An element id a gate dropped from the section named `section` (renamed with its copy, see `renameDropped`). */
export interface DroppedId {
  section: string;
  id: string;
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

// One format override with the byId patches of dropped elements left out.
function prunedOverride(override: unknown, dropped: DroppedId[]): unknown {
  if (!isBag(override) || !isBag(override.sections)) return override;

  const sections = override.sections;
  const entries = Object.entries(sections).map(([name, patch]) => {
    const lost = new Set(dropped.flatMap((entry) => (entry.section === name ? [entry.id] : [])));

    return [name, prunedPatch(patch, lost)] as const;
  });

  return entries.every(([name, patch]) => patch === sections[name])
    ? override
    : { ...override, sections: Object.fromEntries(entries) };
}

/**
 * `formats` without the byId patches that name an element a gate dropped on this render: the variant patches the
 * element where it exists. An id no section ever had is left, and still refused by the formats pass. Untouched
 * (same object) when nothing was dropped.
 */
export function prunedFormats(formats: unknown, dropped: DroppedId[]): unknown {
  if (dropped.length === 0 || !isBag(formats)) return formats;

  const pruned = Object.fromEntries(
    Object.entries(formats).map(([name, override]) => [name, prunedOverride(override, dropped)])
  );

  return Object.keys(formats).every((name) => pruned[name] === formats[name]) ? formats : pruned;
}

/** The descriptor with `formats` pruned as above (same object when nothing changes). */
export function withPrunedFormats<T extends { formats?: unknown }>(descriptor: T, dropped: DroppedId[]): T {
  const formats = prunedFormats(descriptor.formats, dropped);

  return formats === descriptor.formats ? descriptor : { ...descriptor, formats };
}
