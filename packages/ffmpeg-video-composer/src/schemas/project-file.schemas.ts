import { z } from 'zod';
import { describeSchemaDocs } from './schema-docs';
import { registerScopeBlock, registerScopeRule } from '../core/scopes';
import { EvidenceConfigSchema } from './evidence.schemas';
import { evidenceScopeRule } from './evidence-rules';

// `leclap.config.json`: the defaults a project gives every `leclap` command run inside it. The CLI reads
// it (packages/leclap-cli/src/project-file.ts); the engine owns the shape so other hosts can validate it.

const ViewportSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9-]{0,23}$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  })
  .loose();

export const ProjectFileSchema = z
  .object({
    $schema: z.string().optional().describe('The JSON Schema of this file, for the editor.'),
    fonts: z.union([z.string(), z.array(z.string()), z.object({ package: z.string() }).strict()]).optional(),
    brand: z.object({ logo: z.string(), icon: z.string(), theme: z.string() }).partial().strict().optional(),
    viewports: z.array(ViewportSchema).max(8).optional(),
    ffmpeg: z.string().optional(),
    locale: z.string().optional(),
    assets: z.string().optional(),
    build: z.string().optional(),
    /** Free values, readable in a template as `{{ project.<key> }}`, e.g. `{ name: 'acme-monitoring' }`. */
    project: z.record(z.string(), z.unknown()).optional(),
    evidence: EvidenceConfigSchema.optional(),
  })
  .strict();

/**
 * The typed blocks of the project file a template's merged scope may be backed by (`global.scopes`,
 * `project: "evidence"`): the block is exposed as `{{ project.evidence.* }}`, and a render value that overrides
 * one of its keys is checked against the same schema.
 */
export const PROJECT_BLOCK_SCHEMAS: Readonly<Record<string, z.ZodType | undefined>> = {
  evidence: EvidenceConfigSchema,
};

for (const [block, schema] of Object.entries(PROJECT_BLOCK_SCHEMAS)) {
  if (schema) registerScopeBlock(block, schema);
}

registerScopeRule('evidence', evidenceScopeRule);

/** The JSON Schema of `leclap.config.json`, generated from the schema that validates it. */
export function projectFileJsonSchema(): Record<string, unknown> {
  describeSchemaDocs();

  return z.toJSONSchema(ProjectFileSchema, { unrepresentable: 'any', io: 'input' });
}

export type ProjectFile = z.infer<typeof ProjectFileSchema>;
