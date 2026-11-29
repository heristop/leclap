import { z } from 'zod';

// The prose of these schemas lives in config.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// Merged scopes (core/scopes.ts): a named value the template reads as `{{ <scope>.<path> }}`.

export const SCOPE_NAME_PATTERN = /^[a-z]\w*$/;

export const ScopeSchema = z
  .object({
    project: z.string().regex(SCOPE_NAME_PATTERN).optional(),
    defaults: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

export const ScopesSchema = z.record(z.string().regex(SCOPE_NAME_PATTERN), ScopeSchema);
