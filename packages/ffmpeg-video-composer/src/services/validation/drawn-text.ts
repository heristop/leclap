// Copy as a render draws it, for the rules that measure it: `{{ VARIABLE }}` placeholders take the template's
// variables (a value it has none for stays as written), then the section's upperCase / lowerCase applies, as
// the render's own text resolution does (editor/SegmentBuilder.ts resolveSugarText).

export interface CasedSection {
  options?: { upperCase?: boolean; lowerCase?: boolean };
}

/** The text with the template's variables filled in. */
export function withVariables(text: string, variables: Record<string, unknown> | undefined): string {
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (placeholder: string, key: string) => {
    const value = variables?.[key];

    return typeof value === 'string' || typeof value === 'number' ? String(value) : placeholder;
  });
}

/** The first locale's text with the template's variables filled in. */
export function textResolver(variables: Record<string, unknown> | undefined) {
  return (text: Record<string, string | undefined>): string =>
    withVariables(Object.values(text).find((value) => typeof value === 'string') ?? '', variables);
}

/** The text in the section's case. */
export function sectionCase(section: CasedSection, text: string): string {
  if (section.options?.upperCase) return text.toUpperCase();

  return section.options?.lowerCase ? text.toLowerCase() : text;
}
