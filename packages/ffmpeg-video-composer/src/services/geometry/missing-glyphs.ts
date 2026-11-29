// glyph_missing (advisory): a character none of the fonts a text draws with has a glyph for. drawtext and
// Satori both draw a box for it and exit 0, so a render "succeeds" with broken copy. The bundled fonts are
// checked as errors by glyph-coverage.ts; this covers the faces read from disk (global.fonts) and the html
// layers, once their bytes are loaded.

import { isInvisible } from '@/core/font-coverage';
import type { FontMetrics } from '@/core/font-metrics';
import type { GeometryWarning } from './rules';

const MAX_LISTED = 10;

/** The characters of `text` that no face of `faces` can draw, once each, in order. */
export function missingGlyphs(text: string, faces: readonly FontMetrics[]): string[] {
  const missing = new Set<string>();

  for (const char of text) {
    const code = char.codePointAt(0) as number;

    if (!isInvisible(char) && faces.every((face) => face.advanceWidth(code) === null)) missing.add(char);
  }

  return [...missing];
}

/** The advisory for `chars`, drawn at `path` with `fonts` (a label font, or the families a layer loads). */
export function glyphMissingWarning(path: string, chars: readonly string[], fonts: readonly string[]): GeometryWarning {
  const shown = chars
    .slice(0, MAX_LISTED)
    .map((char) => JSON.stringify(char))
    .join(', ');
  const more = chars.length > MAX_LISTED ? ` and ${chars.length - MAX_LISTED} more` : '';
  const owner = fonts.length === 1 ? `the font ${fonts[0]} has no` : `none of the fonts ${fonts.join(', ')} has a`;

  return {
    path,
    code: 'glyph_missing',
    message: `${owner} glyph for ${shown}${more}: each draws as a box`,
    severity: 'warn',
    approx: false,
  };
}
