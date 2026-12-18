import { z } from 'zod';

// The prose of these schemas lives in config.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// The template's typed input contract (core/fields). Descriptions stay short: the web AI prompt embeds the
// JSON schema under a tight size budget.

export const FIELD_TYPES = [
  'text',
  'color',
  'url',
  'media',
  'number',
  'enum',
  'time',
  'list',
  'object',
  'section',
] as const;

export const FIELD_NAME_PATTERN = /^\w+$/;

/** Items a list field takes when it declares no `maxItems`. */
export const DEFAULT_MAX_ITEMS = 24;
export const MAX_ITEMS_LIMIT = 64;

const Translated = z.record(z.string(), z.string());

export type FieldType = (typeof FIELD_TYPES)[number];
export type ScalarFieldType = Exclude<FieldType, 'list' | 'object' | 'section'>;

export interface FieldSpec {
  type: FieldType;
  default?: string | number | unknown[] | Record<string, unknown>;
  required?: boolean;
  maxLength?: number;
  min?: number;
  max?: number;
  /** A number or time the field takes outside min..max, meaning off (a viewport cursor `loop` of 0). */
  off?: number;
  options?: string[];
  label?: Record<string, string>;
  description?: string;
  items?: FieldSpec;
  properties?: Record<string, FieldSpec>;
  minItems?: number;
  maxItems?: number;
}

export type TemplateField = FieldSpec & { name: string };

const FieldSpecShape = {
  type: z.enum(FIELD_TYPES),
  default: z.union([z.string(), z.number(), z.array(z.unknown()), z.record(z.string(), z.unknown())]).optional(),
  required: z.boolean().optional(),
  maxLength: z.number().int().positive().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  off: z.number().optional(),
  options: z.array(z.string()).min(1).optional(),
  label: Translated.optional(),
  description: z.string().optional(),
  items: z.lazy((): z.ZodType<FieldSpec> => FieldSpecSchema).optional(),
  properties: z
    .record(
      z.string().regex(FIELD_NAME_PATTERN),
      z.lazy((): z.ZodType<FieldSpec> => FieldSpecSchema)
    )
    .optional(),
  minItems: z.number().int().nonnegative().optional(),
  maxItems: z.number().int().positive().max(MAX_ITEMS_LIMIT).optional(),
};

const SHAPE_RULES: ReadonlyArray<{ holds: (spec: FieldSpec) => boolean; message: string; path: string }> = [
  {
    holds: (spec) => spec.type !== 'enum' || (spec.options?.length ?? 0) > 0,
    message: 'an enum field needs options',
    path: 'options',
  },
  {
    holds: (spec) => spec.type !== 'list' || spec.items !== undefined,
    message: 'a list field needs items',
    path: 'items',
  },
  {
    holds: (spec) => spec.type !== 'object' || spec.properties !== undefined,
    message: 'an object field needs properties',
    path: 'properties',
  },
];

function withShapeRules<T extends FieldSpec>(schema: z.ZodType<T>): z.ZodType<T> {
  let checked = schema;

  for (const rule of SHAPE_RULES) checked = checked.refine(rule.holds, { message: rule.message, path: [rule.path] });

  return checked;
}

export const FieldSpecSchema: z.ZodType<FieldSpec> = withShapeRules(z.object(FieldSpecShape).strict());

export const NamedFieldSchema: z.ZodType<TemplateField> = withShapeRules(
  z.object({ name: z.string().regex(FIELD_NAME_PATTERN), ...FieldSpecShape }).strict()
);

export const FieldsSchema = z.union([
  z.record(z.string().regex(FIELD_NAME_PATTERN), FieldSpecSchema),
  z.array(NamedFieldSchema),
]);

export type FieldsDeclaration = z.infer<typeof FieldsSchema>;
