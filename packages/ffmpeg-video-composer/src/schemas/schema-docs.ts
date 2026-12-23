// ── schema prose, attached where it is read ─────────────────────────────────────
//
// The browser validates templates synchronously with the schemas, which ride its eager load; their prose is
// read only by the JSON schemas (template.schemas.ts, evidence and project file) and agents. So the described
// modules keep no `.describe()` text: it lives in docs modules (*.docs.ts), keyed by a schema then a dotted
// path inside it, and describeSchemaDocs() attaches it before a JSON schema is built, exactly as a
// `.describe()` would have. Import this module only from code that builds or reads those descriptions.
import { z } from 'zod';
import { AUTHORING_DOCS, AUTHORING_ROOTS } from './authoring.docs';
import { COMPARISON_DOCS } from './layout-comparison.docs';
import { WALKTHROUGH_DOCS } from './layout-walkthrough.docs';
import { LAYER_COMPOSITE_DOCS } from './layer-composite.docs';
import { RemoveBlackSchema } from './layer-composite.schemas';
import { ComparisonLayoutSchema } from './layout.schemas';
import { WalkthroughLayoutSchema } from './layout-walkthrough.schemas';
import { TAKE_DOCS } from './take.docs';
import { TrimSilenceSchema } from './take.schemas';
import { FillerRecordSchema } from './transcribe.schemas';
import { schemaAtPath, type DocRoot } from './schema-doc-paths';

export { innerSchema, schemaMembers } from './schema-doc-paths';

export type DocTarget = { path: string; schema: z.ZodType | undefined; description: string };

const ROOTS: Readonly<Record<string, DocRoot | undefined>> = {
  ...AUTHORING_ROOTS,
  ComparisonLayoutSchema,
  WalkthroughLayoutSchema,
  RemoveBlackSchema,
  TrimSilenceSchema,
  FillerRecordSchema,
};

const DOCS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  ...AUTHORING_DOCS,
  ComparisonLayoutSchema: COMPARISON_DOCS,
  WalkthroughLayoutSchema: WALKTHROUGH_DOCS,
  ...LAYER_COMPOSITE_DOCS,
  ...TAKE_DOCS,
};

/** Every docs entry with the schema it describes (undefined when its root or path names none). */
export function docTargets(): DocTarget[] {
  return Object.entries(DOCS).flatMap(([name, docs]) =>
    Object.entries(docs).map(([path, description]) => {
      const root = ROOTS[name];

      return { path: `${name}:${path}`, schema: root && schemaAtPath(root, path), description };
    })
  );
}

let described = false;

/** Attaches every docs entry to its schema. Idempotent; call it before reading those descriptions. */
export function describeSchemaDocs(): void {
  if (described) return;

  for (const { schema, description } of docTargets()) {
    if (schema) z.globalRegistry.add(schema, { ...z.globalRegistry.get(schema), description });
  }

  described = true;
}
