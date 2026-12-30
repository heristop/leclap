export type Bag = Record<string, unknown>;

export function isBag(value: unknown): value is Bag {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function owns(holder: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(holder, key);
}

/** Read a dotted setting or a schema path. An array path keeps dots inside individual keys literal. */
export function valueAt(data: unknown, path: string | readonly (string | number)[]): unknown {
  const keys = typeof path === 'string' ? path.split('.') : path;

  return keys.reduce<unknown>(
    (node, key) => (node !== null && typeof node === 'object' ? (node as Bag)[key] : undefined),
    data
  );
}
