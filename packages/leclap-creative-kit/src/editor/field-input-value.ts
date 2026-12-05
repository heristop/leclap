// A form answer as the engine takes it. The apps hold every answer as text; a list or object field has no text
// form, so its answer is JSON, and a list of scalars may also be written comma-separated (`fast, local`, as its
// default shows). Pure, shared by the web form's checks and both apps' renders (fields and partial expansion).
import type { TemplateField } from 'ffmpeg-video-composer/src/schemas/fields.schemas.ts';
import { declaredFields } from 'ffmpeg-video-composer/src/core/fields/declared.ts';

const SCALAR_ITEMS = new Set<TemplateField['type']>(['text', 'number', 'color', 'time', 'enum', 'url', 'media']);

export function isStructuredField(contract: TemplateField | undefined): boolean {
  return contract?.type === 'list' || contract?.type === 'object';
}

function parsedJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

function scalarList(contract: TemplateField, value: string): string[] | undefined {
  const itemType = contract.type === 'list' ? contract.items?.type : undefined;

  return itemType && SCALAR_ITEMS.has(itemType) ? value.split(',').map((item) => item.trim()) : undefined;
}

/** The value a field's answer stands for: a list or object field's answer parsed, else the answer as written. */
export function fieldInputValue(contract: TemplateField | undefined, value: string): unknown {
  if (!contract || !isStructuredField(contract) || value.trim() === '') return value;

  return parsedJson(value) ?? scalarList(contract, value) ?? value;
}

/** The answers as a render takes them: a declared list or object field's text answer parsed, the rest as given. */
export function fieldInputValues(global: unknown, answers: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const declared = new Map(declaredFields(global).map((field) => [field.name, field]));

  return Object.fromEntries(
    Object.entries(answers).map(([name, value]) => [
      name,
      typeof value === 'string' ? fieldInputValue(declared.get(name), value) : value,
    ])
  );
}

/** Empty is fine when the template has something to fall back on: a default, or an optional text field. */
export function fieldMayStayEmpty(contract: TemplateField | undefined): boolean {
  if (!contract) return false;

  if (contract.default !== undefined) return true;

  return contract.type === 'text' && contract.required !== true;
}
