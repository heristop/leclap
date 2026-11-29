import type { ContentVariables } from './content-variables';

// The content marks of a partial ref the variable fill (core/partial-variables.ts) produces: which of the variables
// it hands on carry content, and where in the content that came from.

export function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A partial ref the fill produced in another shape than a literal ref with a literal variables object (its `type`
 * or its `variables` came from a placeholder, or the whole ref from content): when any content was read to produce
 * it, every variable it hands on is content.
 */
export function failClosed(
  node: Record<string, unknown>,
  out: Record<string, unknown>,
  own: ReadonlySet<string>,
  content: ContentVariables,
  marks: Map<string, string>
): Map<string, string> {
  const precise = node.type === 'partial' && isBag(node.variables);

  if (own.size === 0 || precise || out.type !== 'partial' || !isBag(out.variables)) return marks;

  for (const key of Object.keys(out.variables)) marks.set(key, sourcesOf(own, content));

  return marks;
}

/**
 * Where in the content what was read comes from: `rows[1].size, rows[1].label`. A value a ref gave an escaping
 * partial, which is not content, is named by its variable.
 */
export function sourcesOf(reads: ReadonlySet<string>, content: ContentVariables | undefined): string {
  return [...new Set([...reads].map((head) => content?.get(head) ?? `the value given for "${head}"`))].join(', ');
}
