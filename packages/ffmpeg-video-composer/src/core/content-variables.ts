// Which variables of a partial ref carry content (a repeat item, a declared field, a scope value), by the path of
// that content (`rows[1].size`, `evidence.headline`). Set by the repeat expansion, the pre-fill and an enclosing
// partial; read by the partial expansion, which guards those values wherever they land (core/partial-variables.ts).

/** Variable name → path of the content it carries. */
export type ContentVariables = ReadonlyMap<string, string>;

// Carried by a partial ref whose variables hold content: a symbol, so it never reaches JSON, the schema or a
// rendered descriptor, and object spreads (`{ ...ref, variables }`) keep it.
const CONTENT = Symbol('content-variables');
export const NO_CONTENT: ContentVariables = new Map();

/** The variables of a partial ref that carry content (set by the repeat expansion and by an enclosing partial). */
export function contentVariables(ref: object): ContentVariables | undefined {
  return (ref as { [CONTENT]?: ContentVariables })[CONTENT];
}

/** The ref with `marks` added to the content variables it already carries. */
export function withContentVariables<T extends object>(ref: T, marks: ContentVariables): T {
  if (marks.size === 0) return ref;

  return Object.assign(ref, { [CONTENT]: new Map([...(contentVariables(ref) ?? []), ...marks]) });
}
