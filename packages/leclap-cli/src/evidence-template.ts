/** True when the template declares a `viewports` field: it is an evidence template, and the evidence checks run. */
export function declaresViewports(template: unknown): boolean {
  const global = (template as { global?: { fields?: Record<string, unknown> } } | null)?.global;

  return Boolean(global?.fields && 'viewports' in global.fields);
}
