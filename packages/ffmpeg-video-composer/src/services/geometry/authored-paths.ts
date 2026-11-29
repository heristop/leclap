import { expandSectionsSafe } from '@/core/expand-sections';
import type { TemplateDescriptor } from '../../schemas/template.schemas';
import { inRequestBudget } from '@/core/request-budget';

interface LoosePartialRef {
  type?: unknown;
  ref?: unknown;
  repeat?: unknown;
}

// Where the sections a `{ type: "partial" }` entry expands into are AUTHORED, mirroring
// expandRefSection's choice of source: the registry partial its `ref` names — the last one with that
// id, as `partialsById` keeps — when that partial has sections, otherwise the entry's own inline
// `sections`. Only there does an edit take effect: expansion discards anything set on the ref itself,
// so a finding addressed to `sections[i].caption` sent an agent to add a caption the renderer throws
// away, and the same finding came back.
function partialSourcePath(raw: TemplateDescriptor, entry: LoosePartialRef, index: number): string {
  const ref = typeof entry.ref === 'string' ? entry.ref.trim() : '';
  const registry: ({ id?: unknown; sections?: unknown } | null | undefined)[] = Array.isArray(raw.partials)
    ? raw.partials
    : [];
  let found = -1;

  for (const [position, partial] of registry.entries()) {
    found = ref !== '' && partial?.id === ref ? position : found;
  }

  return found === -1 || !Array.isArray(registry[found]?.sections)
    ? `sections[${index}].sections`
    : `partials[${found}].sections`;
}

// Where the author edits each EXPANDED section.
//
// `path` is what an MCP agent edits against, so it has to address the descriptor the author holds,
// not the one the model measured. Expansion splices a partial's sections inline, shifting every
// later index — a caption authored at `sections[1]` behind a three-section partial was reported at
// `sections[3]`, which is either the wrong section or none at all.
//
// Rebuilt through the public API rather than by threading provenance through `partials.ts`:
// expansion maps each authored section to 0..n expanded ones *in order*, so expanding one authored
// section at a time (against the same descriptor, so its `partials` registry still resolves) yields
// the counts, and a partial's k-th expanded section is its source's k-th section.
export function authoredSectionPaths(
  raw: TemplateDescriptor,
  section: unknown,
  index: number,
  values?: Readonly<Record<string, unknown>>,
  project?: Readonly<Record<string, unknown>>
): string[] {
  const one = expandSectionsSafe({ ...raw, sections: [section] }, values, { project });
  const produced = one.ok ? ((one.data as TemplateDescriptor).sections?.length ?? 0) : 1;
  const entry = (section ?? {}) as LoosePartialRef;
  // A repeated entry yields copies of its source, so no single source index maps back: address the entry itself.
  const source =
    entry.type === 'partial' && entry.repeat === undefined && one.ok ? partialSourcePath(raw, entry, index) : null;

  return Array.from({ length: produced }, (_, k) => (source === null ? `sections[${index}]` : `${source}[${k}]`));
}

export function authoredPaths(raw: TemplateDescriptor, expandedCount: number): string[] {
  const authored: unknown[] = Array.isArray(raw.sections) ? raw.sections : [];
  // One budget for the whole walk (the request's): each section re-expands the same template.
  const paths = inRequestBudget(() => authored.flatMap((section, index) => authoredSectionPaths(raw, section, index)));

  // A disagreement means the per-section walk and the whole-descriptor one diverged, which would
  // silently mis-address every finding. Identity is wrong in the same way the old code was, but it
  // is at least the failure everyone already reasons about.
  if (paths.length !== expandedCount) {
    return Array.from({ length: expandedCount }, (_, i) => `sections[${i}]`);
  }

  return paths;
}
