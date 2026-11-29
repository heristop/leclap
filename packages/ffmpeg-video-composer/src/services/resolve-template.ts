import { fillScope, resolveFields, type FieldValue } from '@/core/fields';
import { expandSectionsSafe } from '@/core/expand-sections';
import { resolveFormat } from '@/core/formats/resolve';
import { BaseTemplateValidator } from './BaseTemplateValidator';
import type { ValidationError } from './validation/types';

// The descriptor a render starts from for the given values (`leclap resolve`, MCP validate_template include resolved),
// built as the build builds it (director/prepare-build.ts): partials expanded, declared fields filled with
// their typed values (core/fields), then the requested format resolved. global.variables and plain form
// values stay as placeholders: the engine fills them as it draws (text; variables also colours and URLs).
// `errors` is what the render's validation would refuse with these values (strict on declared fields).

export interface ResolvedTemplate {
  descriptor: unknown;
  /** The typed value of every declared field that has one. */
  values: Record<string, FieldValue>;
  errors: ValidationError[];
}

type Values = Readonly<Record<string, unknown>>;

export function resolveTemplate(
  template: unknown,
  values: Values = {},
  options: { format?: string; project?: Record<string, unknown> } = {}
): ResolvedTemplate {
  const expansion = expandSectionsSafe(template, values, { project: options.project });

  if (!expansion.ok) return { descriptor: template, values: {}, errors: [expansion.error] };

  const scoped = options.project === undefined ? expansion.data : fillScope(expansion.data, 'project', options.project);
  const typed = resolveFields(scoped, values);
  const formatted = resolveFormat(typed.descriptor, options.format).descriptor;
  const validation = new BaseTemplateValidator().validateTemplate(template, {
    fields: values,
    format: options.format,
    project: options.project,
  });

  return { descriptor: formatted, values: typed.values, errors: validation.errors ?? [] };
}
