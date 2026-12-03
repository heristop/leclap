import type { TemplateDescriptor } from '../src/schemas/template.schemas';

type Bag = Record<string, unknown>;

/** What an authored template binds to content: the partial variables it fills from a field or a repeat item. */
export interface ContentBound {
  /** Partial variable names bound to content (`steps: "{{ item.steps }}"`). */
  names: Set<string>;
  /** Strings the partial definitions default those variables to: stand-ins an expansion without values leaves. */
  defaults: Set<string>;
}

function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function strings(node: unknown, found: string[] = []): string[] {
  if (typeof node === 'string') found.push(node);

  if (Array.isArray(node)) for (const value of node) strings(value, found);

  if (isBag(node)) for (const value of Object.values(node)) strings(value, found);

  return found;
}

function roots(node: unknown): string[] {
  return strings(node).flatMap((text) => Array.from(text.matchAll(/\{\{\s*([A-Za-z_][\w-]*)/g), (match) => match[1]));
}

function fieldNames(template: TemplateDescriptor): string[] {
  const fields: unknown = template.global?.fields;

  if (Array.isArray(fields)) return fields.map((field: { name: string }) => field.name);

  return isBag(fields) ? Object.keys(fields) : [];
}

function repeatScopes(node: unknown, found: Set<string>): void {
  if (Array.isArray(node)) for (const value of node) repeatScopes(value, found);

  if (!isBag(node)) return;

  if (isBag(node.repeat)) found.add(typeof node.repeat.as === 'string' ? node.repeat.as : 'item');

  for (const value of Object.values(node)) repeatScopes(value, found);
}

function bindings(node: unknown, scopes: Set<string>, found: Array<{ ref: unknown; name: string }>): void {
  if (Array.isArray(node)) for (const value of node) bindings(value, scopes, found);

  if (!isBag(node)) return;

  if (node.type === 'partial' && isBag(node.variables)) {
    for (const [name, value] of Object.entries(node.variables)) {
      if (roots(value).some((root) => scopes.has(root))) found.push({ ref: node.ref, name });
    }
  }

  for (const value of Object.values(node)) bindings(value, scopes, found);
}

/**
 * The partial variables an authored template fills from its declared fields or a repeat item. An expansion without
 * values keeps their definition defaults (and the placeholders inside them), which are not user input.
 */
export function contentBound(authored: TemplateDescriptor): ContentBound {
  const scopes = new Set(fieldNames(authored));
  const found: Array<{ ref: unknown; name: string }> = [];

  repeatScopes(authored.sections, scopes);
  bindings(authored.sections, scopes, found);
  bindings(authored.partials, scopes, found);
  const defaults = found.flatMap(({ ref, name }) => {
    const definition = (authored.partials ?? []).find((partial) => partial.id === ref);

    return strings(isBag(definition?.variables) ? definition.variables[name] : undefined);
  });

  return { names: new Set(found.map(({ name }) => name)), defaults: new Set(defaults) };
}
