import { z } from 'zod';
import { declaredFields, nearestKey } from '@/core/fields';
import {
  contentScopes,
  mergedScopes,
  scopeBlockSchema,
  scopeBlocks,
  scopeRule,
  type ScopeBlockIssue,
  type ScopeBlockSchema,
  type ScopeRuleFinding,
} from '@/core/scopes';
import { PartialError } from '@/core/partial-error';
import type { ValidationError } from './types';
import { fieldDeclarationErrors, structuredFieldErrors } from './field-validation';
import { leafIssues, type SchemaIssue } from './zod-findings';

// The render values a merged scope takes (core/scopes.ts). A scope backed by a typed project block
// (`project: "evidence"`) reads its house style from `leclap.config.json`, and the content of one render may
// override any key of it: every value that is not a declared field is checked against the schema of that
// block, so a misspelt key or a value out of range is reported by its path instead of being ignored. The
// schemas are registered by the Node side (schemas/project-file.schemas.ts): a host that never loads the
// project file schema (the browser, a phone) checks nothing here and carries no block schema.

type Values = Readonly<Record<string, unknown>>;

// The schema under optional and nullable wrappers; for a union, its object branch (labels.position: a scalar or
// one per orientation), whose keys an unknown key is checked against.
function unwrapped(schema: unknown): unknown {
  let current = schema;

  while (current instanceof z.ZodOptional || current instanceof z.ZodNullable) current = current.unwrap();

  if (!(current instanceof z.ZodUnion)) return current;

  return (current.options as unknown[]).map(unwrapped).find((option) => option instanceof z.ZodObject) ?? current;
}

// The keys of the object the path reaches inside the schema, for the "did you mean" of an unknown key.
function keysAt(schema: unknown, path: ReadonlyArray<PropertyKey>): string[] {
  const reached = path.reduce<unknown>((current, key) => {
    const holder = unwrapped(current);

    return holder instanceof z.ZodObject ? holder.shape[String(key)] : undefined;
  }, schema);
  const holder = unwrapped(reached);

  return holder instanceof z.ZodObject ? Object.keys(holder.shape) : [];
}

function unknownKey(scope: string, at: ReadonlyArray<PropertyKey>, key: string, allowed: string[]): ValidationError {
  const suggestion = nearestKey(key, allowed);

  return {
    path: [scope, ...at, key].join('.'),
    code: 'scope_unknown_key',
    message: `"${key}" is not a key of ${[scope, ...at].join('.')}`,
    hint: suggestion === undefined ? `Its keys: ${allowed.join(', ')}.` : `Did you mean "${suggestion}"?`,
    ...(suggestion !== undefined && { suggestion }),
    kind: 'judgement',
  };
}

function issueErrors(scope: string, schema: ScopeBlockSchema, issue: ScopeBlockIssue): ValidationError[] {
  if (issue.code === 'unrecognized_keys') {
    return (issue.keys ?? []).map((key) => unknownKey(scope, issue.path, key, keysAt(schema, issue.path)));
  }

  return [
    {
      path: [scope, ...issue.path].join('.'),
      code: 'scope_invalid_value',
      message: issue.message,
      kind: 'judgement',
    },
  ];
}

function isBag(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// The names a render value binds besides a scope key: the keys of every `variables` object (global, partials,
// refs) and the form fields.
function bindingNames(node: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(node)) for (const child of node as unknown[]) bindingNames(child, found);

  if (!isBag(node)) return found;

  for (const name of boundHere(node)) found.add(name);

  for (const child of Object.values(node)) bindingNames(child, found);

  return found;
}

function boundHere(node: Record<string, unknown>): string[] {
  const variables = isBag(node.variables) ? Object.keys(node.variables) : [];
  const fields = node.type === 'form' && isBag(node.options) ? node.options.fields : undefined;
  const named = (Array.isArray(fields) ? (fields as unknown[]) : []).filter(
    (field): field is { name: string } => isBag(field) && typeof field.name === 'string'
  );

  return [...variables, ...named.map((field) => field.name)];
}

/**
 * What the render's values hold that the typed block behind a scope does not accept. A declared field is not
 * checked here; nor is a value named after a template variable or a form field, unless the block has that key too
 * (the value lands in the scope as well, so it is checked).
 */
export function scopeValueErrors(template: unknown, values: Values | undefined): ValidationError[] {
  if (values === undefined) return [];

  const global = (template as { global?: unknown } | null)?.global;
  const declared = new Set(declaredFields(global).map((field) => field.name));
  const bindings = bindingNames(template);

  return Object.entries(scopeBlocks(template)).flatMap(([scope, block]) => {
    const schema = scopeBlockSchema(block);

    if (!schema) return [];

    const keys = new Set(keysAt(schema, []));
    const given = Object.fromEntries(
      Object.entries(values).filter(([key]) => !declared.has(key) && !(bindings.has(key) && !keys.has(key)))
    );
    const raw = (schema.safeParse(given).error?.issues ?? []) as SchemaIssue[];
    // A union (labels.position: a scalar or one per orientation) names the leaf the value missed, not the union.
    const issues = leafIssues(raw, given) as unknown as ScopeBlockIssue[];

    return issues.flatMap((issue) => issueErrors(scope, schema, issue));
  });
}

function asError(found: ScopeRuleFinding): ValidationError {
  return {
    path: found.path,
    code: found.code,
    message: found.message,
    ...(found.hint !== undefined && { hint: found.hint }),
    kind: 'judgement',
  };
}

/**
 * What the rules of the typed blocks report across their merged keys (one half in leclap.config.json, the other in
 * the content file): refusals as errors, advisories as warnings, each at its scope path.
 */
export function scopeRuleFindings(
  template: unknown,
  values: Values | undefined,
  project: Values | undefined
): { errors: ValidationError[]; warnings: ValidationError[] } {
  const rules = Object.entries(scopeBlocks(template)).flatMap(([scope, block]) => {
    const rule = scopeRule(block);

    return rule ? [{ scope, rule }] : [];
  });

  if (rules.length === 0) return { errors: [], warnings: [] };

  const global = (template as { global?: unknown } | null)?.global;
  const declared = new Set(declaredFields(global).map((field) => field.name));
  const given = Object.fromEntries(Object.entries(values ?? {}).filter(([key]) => !declared.has(key)));
  const merged = mergedOrNull(template, given, { ...project });

  // A scope that cannot merge (a loop of its own references) is the expansion's finding, reported there.
  if (merged === null) return { errors: [], warnings: [] };

  const content = contentScopes(template, given, { ...project });
  const findings = rules.flatMap(({ scope, rule }) =>
    rule(merged[scope], content[scope], template, values).map((found) =>
      found.root === 'content' ? found : { ...found, path: `${scope}.${found.path}` }
    )
  );

  return {
    errors: findings.filter((found) => found.severity === 'error').map(asError),
    warnings: findings.filter((found) => found.severity === 'warn').map(asError),
  };
}

/** The render's values against the typed blocks and the fields, then the cross-key rules of those blocks. */
export function renderValueFindings(
  template: unknown,
  values: Values | undefined,
  project: Values | undefined
): { errors: ValidationError[]; warnings: ValidationError[] } {
  // A field declaration that does not fit the schema is refused before any value is coerced through it.
  const declaration = fieldDeclarationErrors(template);

  if (declaration.length > 0) return { errors: declaration, warnings: [] };

  const errors = [...scopeValueErrors(template, values), ...structuredFieldErrors(template, values)];

  if (errors.length > 0) return { errors, warnings: [] };

  return scopeRuleFindings(template, values, project);
}

function mergedOrNull(template: unknown, given: Values, project: Values): Record<string, unknown> | null {
  try {
    return mergedScopes(template, given, project);
  } catch (error) {
    if (error instanceof PartialError) return null;

    throw error;
  }
}
