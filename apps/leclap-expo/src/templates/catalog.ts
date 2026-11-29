import type { Template, TemplateDescriptor } from '@/src/types';
import { resolveTemplateRef, type TemplateDescriptor as KitDescriptor } from '@leclap/creative-kit';
import { APP_PARTIALS, expandPartialsWithRegistry } from '@leclap/creative-kit/partials';
import { SAMPLE_TEMPLATES, type CatalogTemplate } from './sampleTemplates';
import type { UserTemplate } from '@/src/stores/useUserTemplateStore';

/**
 * The local, serverless template catalog. The app no longer fetches `/templates` from a server —
 * the list is bundled samples plus whatever the user composed in the editor (persisted on-device).
 * Both are mapped to the UI's `Template` shape ({ name, content }).
 */

// Templates reference reusable section fragments as `{ type: 'partial', ref }` (e.g. the brand
// `logo-bumper-portrait`). They expand against the bundled partial registry — at catalog load, before the cards
// read sections, and again at compile with the viewer's answers (`values`) — so the validator and engine only
// ever see real sections (matches the web's materializeTemplatePartials). A partial that escapes its values
// needs the answers before it expands, which is why compile expands the authored template again. Throws a
// PartialError (code, message) when the template cannot expand: the compile reports it, never a substitute.
export const expandCatalogPartials = (
  descriptor: TemplateDescriptor,
  values?: Readonly<Record<string, unknown>>
): TemplateDescriptor =>
  expandPartialsWithRegistry(
    descriptor as unknown as KitDescriptor,
    APP_PARTIALS,
    values
  ) as unknown as TemplateDescriptor;

// A template whose partials cannot expand (a stale user template naming a partial that is gone) keeps its
// authored content but is marked unavailable, with the reason: it is left out of the list, and opening it
// still compiles from `authored`, which reports the same refusal.
const toTemplate = (entry: CatalogTemplate | UserTemplate): Template => {
  const base = { id: entry.id, name: entry.name, authored: entry.descriptor, source: entry.source };

  try {
    return { ...base, content: expandCatalogPartials(entry.descriptor) };
  } catch (error) {
    const unavailable = error instanceof Error ? error.message : 'This template cannot be expanded.';

    return { ...base, content: entry.descriptor, unavailable };
  }
};

/** Every template, the unavailable ones included: user templates first (most recently created on top), then the bundled samples. */
const allTemplates = (userTemplates: UserTemplate[]): Template[] => [
  ...userTemplates.map(toTemplate),
  ...SAMPLE_TEMPLATES.map(toTemplate),
];

/** The templates to list: user templates first (most recently created on top), then the bundled samples. */
export const buildCatalog = (userTemplates: UserTemplate[]): Template[] =>
  allTemplates(userTemplates).filter((template) => template.unavailable === undefined);

/**
 * Resolve a single template by name across user templates then samples. A project saved on a retired
 * variant ("Present Yourself (Portrait)") opens the sample that absorbed it.
 */
export const findInCatalog = (userTemplates: UserTemplate[], name: string): Template | undefined => {
  const catalog = allTemplates(userTemplates);
  const named = catalog.find((t) => t.name === name);

  if (named) return named;

  const { id } = resolveTemplateRef(name);

  return catalog.find((t) => t.source === 'sample' && t.id === id);
};
