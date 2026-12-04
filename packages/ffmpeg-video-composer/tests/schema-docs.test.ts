import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { COMPARISON_DOCS } from '@/schemas/layout-comparison.docs';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { WALKTHROUGH_DOCS } from '@/schemas/layout-walkthrough.docs';
import { docTargets, innerSchema, schemaMembers } from '@/schemas/schema-docs';

// Every key of a layout, by dotted path ('panes.trim.from'), each schema once: the comparison's geometry
// overrides reuse the geometry keys, so they are listed under `geometry` only.
function keyPaths(root: z.ZodType): string[] {
  const seen = new Set<z.ZodType>();
  const paths: string[] = [];
  const walk = (schema: z.ZodType, prefix: string): void => {
    const chain: z.ZodType[] = [];

    for (let node: z.ZodType | undefined = schema; node; node = innerSchema(node)) chain.push(node);

    for (const node of chain) {
      for (const [key, child] of schemaMembers(node)) {
        if (seen.has(child) || /^\d+$/.test(key)) continue;

        seen.add(child);
        paths.push(`${prefix}${key}`);
        walk(child, `${prefix}${key}.`);
      }
    }
  };

  walk(root, '');

  return paths;
}

describe('schema docs', () => {
  it('every key of the comparison layout has prose of its own', () => {
    const missing = keyPaths(ComparisonLayoutSchema).filter((path) => (COMPARISON_DOCS[path] ?? '').length < 40);

    expect(missing).toEqual([]);
  });

  it('every key of the walkthrough layout has prose of its own', () => {
    const missing = keyPaths(WalkthroughLayoutSchema).filter((path) => (WALKTHROUGH_DOCS[path] ?? '').length < 40);

    expect(missing).toEqual([]);
  });

  // Prose is attached to the schema a path names; two paths on one schema would overwrite each other, and a
  // schema described elsewhere would lose its own text (a clone may inherit its original's).
  it('every docs entry names a schema of its own', () => {
    const targets = docTargets();
    const unresolved = targets.filter((target) => !target.schema).map((target) => target.path);
    const schemas = targets.map((target) => target.schema);
    const ownProse = (schema: z.ZodType | undefined): boolean => {
      const parent = schema?._zod.parent as z.ZodType | undefined;

      return schema?.description !== undefined && schema.description !== parent?.description;
    };
    const described = targets.filter((target) => ownProse(target.schema)).map((target) => target.path);

    expect(unresolved).toEqual([]);
    expect(new Set(schemas).size).toBe(schemas.length);
    expect(described).toEqual([]);
  });

  // validate_template reports these before a render; get_template_schema says so where reveal is described.
  it('the reveal prose names the wipe refusals', () => {
    expect(COMPARISON_DOCS.reveal).toContain('comparison_wipe_rects');
    expect(COMPARISON_DOCS.reveal).toContain('comparison_wipe_sizes');
  });

  it('the generated schema says a pane rect is in capture pixels', async () => {
    const { templateDescriptorJsonSchema } = await import('@/schemas/template.schemas');
    const schema = JSON.stringify(templateDescriptorJsonSchema);

    expect(schema).toContain('in capture pixels');
    expect(schema).not.toContain('"description":"A rect of a comparison pane."');
  });
});
