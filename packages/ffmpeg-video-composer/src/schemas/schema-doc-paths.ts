// Paths inside a schema, for the docs modules (schema-docs.ts). A path names an object key ('panes.trim.from')
// or a union, tuple or intersection member by index ('options.0'); wrappers (optional, default, nullable),
// list items, record values and lazy schemas are stepped through. '#n' at the end names the n-th schema
// inside the one the path reaches (the inner schema of an optional), '' the schema itself. A root may also be
// a shape of fields spread into several schemas: the path then starts with one of its keys.
import type { z } from 'zod';

type Def = {
  type: string;
  shape?: Record<string, z.ZodType>;
  innerType?: z.ZodType;
  element?: z.ZodType;
  valueType?: z.ZodType;
  getter?: () => z.ZodType;
  in?: z.ZodType;
  out?: z.ZodType;
  options?: z.ZodType[];
  items?: z.ZodType[];
  left?: z.ZodType;
  right?: z.ZodType;
};

function defOf(schema: z.ZodType): Def {
  return schema._zod.def;
}

/** The schema one keyless step inside: a wrapper's, a list's item, a record's value, a pipe's checked side. */
export function innerSchema(schema: z.ZodType): z.ZodType | undefined {
  const def = defOf(schema);

  if (def.type === 'lazy') return def.getter?.();

  if (def.type === 'pipe' && def.in) return defOf(def.in).type === 'transform' ? def.out : def.in;

  return def.innerType ?? def.element ?? def.valueType;
}

/** What a path segment can name: an object's keys, or a union's, tuple's or intersection's members by index. */
export function schemaMembers(schema: z.ZodType): Array<[string, z.ZodType]> {
  const def = defOf(schema);

  if (def.shape) return Object.entries(def.shape);

  const members = def.options ?? def.items ?? (def.left && def.right ? [def.left, def.right] : []);

  return members.map((member, index) => [String(index), member]);
}

function member(schema: z.ZodType, segment: string): z.ZodType | undefined {
  for (let node: z.ZodType | undefined = schema; node; node = innerSchema(node)) {
    const found = schemaMembers(node).find(([key]) => key === segment);

    if (found) return found[1];
  }

  return undefined;
}

/** What docs are keyed by: a schema, or a shape of fields that several schemas spread. */
export type DocRoot = z.ZodType | Readonly<Record<string, z.ZodType>>;

function isSchema(root: DocRoot): root is z.ZodType {
  return '_zod' in root;
}

/** The schema a docs path names inside `root`, or undefined when the path leads nowhere. */
export function schemaAtPath(root: DocRoot, path: string): z.ZodType | undefined {
  const [keys, depth = '0'] = path.split('#');
  const segments = keys ? keys.split('.') : [];
  const [first = '', ...rest] = segments;
  let node: z.ZodType | undefined = isSchema(root) ? root : root[first];

  for (const segment of isSchema(root) ? segments : rest) node = node && member(node, segment);

  for (let step = 0; node && step < Number(depth); step++) node = innerSchema(node);

  return node;
}
