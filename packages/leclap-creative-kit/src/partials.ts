// Template "partials": reusable section fragments referenced from a template via
// `{ "type": "partial", "ref": "<id>" }` instead of being copy-pasted. Expanded at load — before
// validation and compilation — so the schema, validator, and engine only ever see real sections.
import type { PartialValue, TemplateDescriptor, TemplatePartial } from './types';
// APP_PARTIALS is generated from src/partials/*.json by scripts/gen-partials.ts — declare a partial
// by dropping a JSON in src/partials/ (id = filename) and running `pnpm gen:partials`, no edit here.
import { APP_PARTIALS } from './partials.generated';
import { expandSectionsSafe } from 'ffmpeg-video-composer/src/core/expand-sections.ts';
import { PartialError } from 'ffmpeg-video-composer/src/core/partial-error.ts';

// TemplatePartial lives in ./types (so the generated registry can reference it without a cycle);
// re-exported here to keep `@leclap/creative-kit/partials` the single import site for consumers.
export type { PartialValue, TemplatePartial };

export { APP_PARTIALS };

export function partialsById(partials: TemplatePartial[]): Record<string, TemplatePartial | undefined> {
  return Object.fromEntries(partials.map((partial) => [partial.id, partial]));
}

type EngineExpansion = ReturnType<typeof expandSectionsSafe>;

// The engine's own entry (repeat, the ref pre-fill from the fields, the project and global.scopes, then the
// partials), with the catalog's partials under the template's own: a template partial of the same id wins. The
// registry is not left in the result; the template's own `partials` are kept as written.
function expandThroughEngine(
  descriptor: TemplateDescriptor,
  partials: TemplatePartial[],
  values?: Readonly<Record<string, unknown>>
): EngineExpansion {
  const own = Array.isArray(descriptor.partials) ? (descriptor.partials as TemplatePartial[]) : undefined;
  const result = expandSectionsSafe({ ...descriptor, partials: [...partials, ...(own ?? [])] }, values);

  if (!result.ok) return result;

  const { partials: _registry, ...rest } = result.data as TemplateDescriptor;

  return { ...result, data: own ? { ...rest, partials: own } : rest };
}

/**
 * Replace every `{ type: "partial", ref }` section with the referenced partial's real sections, through the
 * engine's own expansion so the editor previews exactly what renders: a `repeat`, the ref variables a field, the
 * project or a scope fills (before a partial that escapes its values sees them), nested partials, `{{ key }}`
 * variables, a ref `duration` that stretches only the partial's hold, its sync points exported as `cue:<id>`,
 * and an `align` onto a beat or cue. `values` are the render's field inputs; without them a field takes its
 * default and a list with none expands to one stand-in, as when a template is validated on its own. Idempotent
 * (a descriptor with no partial refs keeps its sections) and throws a PartialError when it cannot expand.
 */
export function expandPartialsWithRegistry(
  descriptor: TemplateDescriptor,
  partials: TemplatePartial[] = APP_PARTIALS,
  values?: Readonly<Record<string, unknown>>
): TemplateDescriptor {
  const result = expandThroughEngine(descriptor, partials, values);

  if (!result.ok) {
    const { path, code, message, hint } = result.error;

    throw new PartialError(path, code, message, hint);
  }

  return result.data as TemplateDescriptor;
}

export function expandPartials(descriptor: TemplateDescriptor): TemplateDescriptor {
  return expandPartialsWithRegistry(descriptor, APP_PARTIALS);
}

export type PartialExpansion =
  | { ok: true; data: unknown }
  | { ok: false; error: { path: string; message: string; code: string } };

/**
 * Validation-friendly wrapper around {@link expandPartials}: passes non-objects through untouched
 * and turns a refusal into a structured error instead of an exception. Used by the
 * validator so partials are expanded before the schema + reference checks run.
 */
export function expandPartialsSafe(templateData: unknown): PartialExpansion {
  if (templateData === null || typeof templateData !== 'object') {
    return { ok: true, data: templateData };
  }

  try {
    const result = expandThroughEngine(templateData as TemplateDescriptor, APP_PARTIALS);

    return result.ok ? { ok: true, data: result.data } : { ok: false, error: result.error };
  } catch (error) {
    return {
      ok: false,
      error: {
        path: 'partial',
        message: error instanceof Error ? error.message : 'Unknown template partial',
        code: 'unknown_partial',
      },
    };
  }
}
