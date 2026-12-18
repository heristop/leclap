import { z } from 'zod';
import { declaredFields } from '@/core/fields';
import { scopeBlocks } from '@/core/scopes';
import { PROJECT_BLOCK_SCHEMAS } from '@/schemas/project-file.schemas';
import { describeSchemaDocs } from '@/schemas/schema-docs';
import type { FieldSpec } from '@/schemas/fields.schemas';

// The JSON Schema of a template's content file (`leclap render --content`), generated from what validates it:
// the declared fields (`global.fields`) and, for a merged scope backed by a typed project block, the keys of
// that block, each of which one render may override. An editor that reads `$schema` completes and checks the
// file with the rules `leclap validate` applies.

type Json = Record<string, unknown>;

const SCALARS: Record<string, (spec: FieldSpec) => Json> = {
  text: (spec) => ({ type: 'string', ...(spec.maxLength !== undefined && { maxLength: spec.maxLength }) }),
  color: () => ({ type: 'string' }),
  url: () => ({ type: 'string' }),
  media: () => ({ type: 'string' }),
  number: (spec) => ({
    type: 'number',
    ...(spec.min !== undefined && { minimum: spec.min }),
    ...(spec.max !== undefined && { maximum: spec.max }),
  }),
  enum: (spec) => ({ enum: spec.options ?? [] }),
  time: () => ({ type: ['number', 'string'] }),
};

function objectSchema(properties: Record<string, FieldSpec>): Json {
  const required = Object.entries(properties).flatMap(([key, property]) => (property.required ? [key] : []));

  return {
    type: 'object',
    properties: Object.fromEntries(
      Object.entries(properties).map(([key, property]) => [key, fieldJsonSchema(property)])
    ),
    ...(required.length > 0 && { required }),
    additionalProperties: false,
  };
}

function listSchema(spec: FieldSpec): Json {
  return {
    type: 'array',
    ...(spec.items && { items: fieldJsonSchema(spec.items) }),
    ...(spec.minItems !== undefined && { minItems: spec.minItems }),
    ...(spec.maxItems !== undefined && { maxItems: spec.maxItems }),
  };
}

// A section the content gives: its keys are the section schema's, which validation applies (core/fields/section-field.ts).
const SECTION_SHAPE: Json = { type: 'object', properties: { type: { type: 'string' } }, required: ['type'] };

function shapeOf(spec: FieldSpec): Json {
  if (spec.type === 'list') return listSchema(spec);

  if (spec.type === 'section') return SECTION_SHAPE;

  if (spec.type === 'object') return objectSchema(spec.properties ?? {});

  return SCALARS[spec.type](spec);
}

/** The JSON Schema of one declared field. */
export function fieldJsonSchema(spec: FieldSpec): Json {
  return {
    ...shapeOf(spec),
    ...(spec.description !== undefined && { description: spec.description }),
    ...(spec.default !== undefined && { default: spec.default }),
  };
}

// The keys of every typed block behind a merged scope, and the definitions (`$defs`) those keys point at.
function blockSchemas(template: unknown): { properties: Json; defs: Json } {
  describeSchemaDocs();

  const schemas = Object.values(scopeBlocks(template)).flatMap((block) => {
    const schema = PROJECT_BLOCK_SCHEMAS[block];

    return schema ? [z.toJSONSchema(schema, { unrepresentable: 'any', io: 'input' })] : [];
  });

  return {
    properties: Object.assign({}, ...schemas.map((schema) => schema.properties ?? {})) as Json,
    defs: Object.assign({}, ...schemas.map((schema) => schema.$defs ?? {})) as Json,
  };
}

/** The JSON Schema of the content file of a template: its declared fields and the keys of its merged scopes. */
export function contentJsonSchema(template: unknown): Json {
  const global = (template as { global?: unknown } | null)?.global;
  const fields = declaredFields(global);
  const required = fields.filter((field) => field.required).map((field) => field.name);
  const blocks = blockSchemas(template);

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    type: 'object',
    properties: {
      $schema: { type: 'string' },
      ...blocks.properties,
      ...Object.fromEntries(fields.map(({ name, ...spec }) => [name, fieldJsonSchema(spec)])),
    },
    patternProperties: { '^_': {} },
    ...(required.length > 0 && { required }),
    additionalProperties: false,
    ...(Object.keys(blocks.defs).length > 0 && { $defs: blocks.defs }),
  };
}
