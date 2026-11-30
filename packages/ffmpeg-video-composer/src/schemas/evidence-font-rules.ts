import { FONTS } from '../core/fonts';
import type { ScopeRuleFinding } from '../core/scopes';
import { KNOWN_FONTS_HINT } from '../services/template-validation-rules';

// Part of evidenceScopeRule (schemas/evidence-rules.ts), Node only: the fallback family appended to the font stacks
// of the HTML layers must be one the engine can load, as every other template font must.

function known(name: string, declared: readonly unknown[]): boolean {
  const wanted = name.trim().toLowerCase();
  const families = declared.map((face) =>
    typeof face === 'object' && face !== null ? String((face as { family?: unknown }).family).toLowerCase() : ''
  );

  return (
    families.includes(wanted) ||
    FONTS.some((font) => [font.cssFamily, font.label, font.id].some((candidate) => candidate.toLowerCase() === wanted))
  );
}

/** unknown_font for a `theme.fallbackFont` that is neither a bundled family nor declared in `fonts`. */
export function fallbackFontFindings(merged: unknown): ScopeRuleFinding[] {
  const bag =
    typeof merged === 'object' && merged !== null
      ? (merged as { theme?: { fallbackFont?: unknown }; fonts?: unknown })
      : {};
  const name = bag.theme?.fallbackFont;

  if (typeof name !== 'string' || known(name, Array.isArray(bag.fonts) ? (bag.fonts as unknown[]) : [])) return [];

  return [
    {
      path: 'theme.fallbackFont',
      code: 'unknown_font',
      message: `Evidence theme: unknown fallback font "${name}" (${KNOWN_FONTS_HINT})`,
      hint: 'Use a bundled family, or declare the family in fonts.',
      severity: 'error',
    },
  ];
}
