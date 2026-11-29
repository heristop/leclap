import type { TemplatePartial } from '@leclap/creative-kit/partials';

const TOKEN_RE = /\{\{\s*([\w.-]+)\s*\}\}/g;

// Collect every `{{ token }}` referenced in a value, deep-walking objects and arrays.
function collectTokens(node: unknown, out: string[]): void {
  if (typeof node === 'string') {
    for (const match of node.matchAll(TOKEN_RE)) {
      out.push(match[1]);
    }

    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      collectTokens(item, out);
    }

    return;
  }

  if (node !== null && typeof node === 'object') {
    for (const value of Object.values(node)) {
      collectTokens(value, out);
    }
  }
}

/**
 * The variable names a text row can set: every `{{ token }}` referenced anywhere in the partial's sections,
 * plus the keys of its declared `variables` defaults, de-duplicated in first-seen order. A path
 * (`{{ hold.at }}`, `{{ item.name }}`) and a variable whose default is typed (a number, a boolean, a list, an
 * object or null) are left out: a row would overwrite them with text.
 */
export function partialVariableNames(partial: Pick<TemplatePartial, 'sections' | 'variables'>): string[] {
  const defaults = partial.variables ?? {};
  const names: string[] = [];
  collectTokens(partial.sections, names);
  names.push(...Object.keys(defaults));

  const editable = (name: string): boolean =>
    !name.includes('.') && (!Object.hasOwn(defaults, name) || typeof defaults[name] === 'string');

  return [...new Set(names)].filter(editable);
}

type SeedTarget = { variables: ReadonlyArray<unknown>; typedVariables?: Record<string, unknown> };

/**
 * The empty rows to seed when a partial is picked: one per name the partial exposes with no default of its own.
 * Nothing once the author has rows, or when the ref already carries typed variables (a loaded template's ref is
 * set up as written); a seeded blank never stands in for a default.
 */
export function partialSeedRows(
  section: SeedTarget,
  partial: Pick<TemplatePartial, 'sections' | 'variables'>
): Array<{ name: string; value: string }> {
  if (section.variables.length > 0 || Object.keys(section.typedVariables ?? {}).length > 0) {
    return [];
  }

  const defaults = partial.variables ?? {};

  return partialVariableNames(partial)
    .filter((name) => !Object.hasOwn(defaults, name))
    .map((name) => ({ name, value: '' }));
}
