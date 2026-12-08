import { declaredFields, type FieldInput, type TemplateDescriptor } from 'ffmpeg-video-composer';
import { z } from 'zod';

// Values for a template's fields as an agent passes them: the declared `global.fields` take typed values
// (a number for a number field, an array for a list, an object for an object), form fields take text. The
// engine coerces each one by its declared type.
// Not recursive: a recursive schema reaches clients as `$ref` / `$defs`, which tool-schema readers handle
// unevenly. The engine checks the nested values against the field's declaration.
const fieldInput = z.union([
  z.string(),
  z.number(),
  z.boolean(),
  z.array(z.unknown()),
  z.record(z.string(), z.unknown()),
]);

export const fieldsArg = z
  .record(z.string(), fieldInput)
  .optional()
  .describe('Values for global.fields and form fields, by name; a list or object field takes an array or object.');

export type FieldArgs = z.infer<typeof fieldsArg>;

/** The engine's ProjectConfig.fields: a scalar as the text the CLI would pass, a list or object as given. */
export function fieldValues(fields: FieldArgs): Record<string, FieldInput> | undefined {
  if (!fields) return undefined;

  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [
      name,
      typeof value === 'object' ? (value as FieldInput) : String(value),
    ])
  );
}

export const fieldContractSchema = z
  .array(
    z.object({
      name: z.string(),
      type: z.string(),
      required: z.boolean(),
      default: z.union([z.string(), z.number(), z.array(z.unknown()), z.record(z.string(), z.unknown())]).optional(),
    })
  )
  .optional()
  .describe('The declared global.fields: what compose_video `fields` fills (typed; a default makes it optional).');

export type FieldContract = z.infer<typeof fieldContractSchema>;

/** The declared field contract, or undefined when the template declares none (the key then disappears). */
export function fieldContract(descriptor: TemplateDescriptor): FieldContract {
  const fields = declaredFields(descriptor.global);

  if (fields.length === 0) return undefined;

  return fields.map((field) => ({
    name: field.name,
    type: field.type,
    required: field.required === true,
    ...(field.default === undefined ? {} : { default: field.default }),
  }));
}

// The form field names the template collects — what compose_video expects in `fields`.
export function formFields(descriptor: TemplateDescriptor): string[] {
  return (descriptor.sections ?? [])
    .filter((section) => section.type === 'form')
    .flatMap((section) => section.options?.fields ?? [])
    .map((field) => field.name);
}

/**
 * The values the engine gets with a descriptor already filled. A template with scopes (the evidence template's
 * `evidence` block) is checked again by the engine against the values it is given: the descriptor no longer declares
 * its fields, so a declared one would be reported as "not a key" of its scope. It is left out there (the descriptor
 * carries it); a template without scopes is passed everything.
 */
export function engineFields(template: { global?: unknown }, fields: FieldArgs): ReturnType<typeof fieldValues> {
  const values = fieldValues(fields);
  const global = template.global as { scopes?: unknown } | undefined;

  if (!values || !global?.scopes) return values;
  const declared = new Set(declaredFields(global).map((field) => field.name));

  return Object.fromEntries(Object.entries(values).filter(([name]) => !declared.has(name)));
}
