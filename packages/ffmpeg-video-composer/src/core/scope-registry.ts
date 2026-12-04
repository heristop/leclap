// The project-block schemas and cross-key rules of merged scopes (core/scopes.ts), registered by the Node entry.

/** A schema a project block is checked with: what `safeParse` of a zod schema returns, kept structural here. */
export interface ScopeBlockSchema {
  safeParse(value: unknown): { success: boolean; error?: { issues: ReadonlyArray<ScopeBlockIssue> } };
}

export interface ScopeBlockIssue {
  code?: string;
  path: ReadonlyArray<PropertyKey>;
  message: string;
  keys?: string[];
}

const BLOCK_SCHEMAS = new Map<string, ScopeBlockSchema>();

/** What a scope rule reports on the merged value of a scope: a refusal (`error`) or an advisory (`warn`). */
export interface ScopeRuleFinding {
  /** Relative to the scope's block, unless `root` is `content`. */
  path: string;
  /** `content` when the path points into the render's values (`viewports[0].sides`), not into the scope block. */
  root?: 'content';
  code: string;
  message: string;
  hint?: string;
  severity: 'error' | 'warn';
}

/**
 * A check across the keys of a merged scope: `merged` holds every layer, `given` only what content set, `values` the
 * render's values as given (the declared fields included).
 */
export type ScopeRule = (merged: unknown, given: unknown, template: unknown, values?: unknown) => ScopeRuleFinding[];

const BLOCK_RULES = new Map<string, ScopeRule>();

/** A rule over the merged block, registered by the Node entry next to its schema. */
export function registerScopeRule(block: string, rule: ScopeRule): void {
  BLOCK_RULES.set(block, rule);
}

export function scopeRule(block: string): ScopeRule | undefined {
  return BLOCK_RULES.get(block);
}

/**
 * Types a project block (`leclap.config.json`'s `evidence`): a render value that overrides one of its keys is
 * then checked against the schema. Registered by the Node entry (schemas/project-file.schemas.ts), so the
 * browser and device bundles carry no block schema.
 */
export function registerScopeBlock(block: string, schema: ScopeBlockSchema): void {
  BLOCK_SCHEMAS.set(block, schema);
}

export function scopeBlockSchema(block: string): ScopeBlockSchema | undefined {
  return BLOCK_SCHEMAS.get(block);
}
