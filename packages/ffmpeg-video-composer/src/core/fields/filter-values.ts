// What a raw filter value is and what it may not carry. A leaf module: the field pass (resolve.ts), the scope
// fill (core/scope-fill.ts) and the partial variables (core/partial-variables.ts) share it.

type Path = ReadonlyArray<string | number>;

// Filtergraph syntax: a value carrying any of these could close the option or the filter and start another.
// Control characters (newlines, NUL…) end an argument just as well.
const FILTERGRAPH_UNSAFE = /[,;:'"[\]\\=\p{Cc}]/u;

export function hasFiltergraphSyntax(text: string): boolean {
  return FILTERGRAPH_UNSAFE.test(text);
}

// `…filters.<n>.type`, `…filters.<n>.value` and `…filters.<n>.values.<key>` with a key other than drawtext's
// text: forwarded to FFmpeg as it is written.
export function isRawFilterValue(path: Path): boolean {
  const at = path.findIndex((key, index) => typeof key === 'number' && path[index - 1] === 'filters');
  const slot = at < 0 ? undefined : path[at + 1];

  if (slot === 'type' || slot === 'value') return path.length === at + 2;

  const key = slot === 'values' ? path[at + 2] : undefined;

  return key !== undefined && key !== 'text' && key !== 'textExpr';
}
