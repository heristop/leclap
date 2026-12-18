import { z } from 'zod';

// A font family name of the evidence blocks: letters, digits, spaces and hyphens only. It reaches a CSS
// font-family declaration (the template quotes it), so nothing that opens a comment, a function, a rule or a
// second declaration is a family.
export const FontFamily = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{N} -]+$/u, 'a font family name');

/** The family the cards, the comparison text and the badges and chips fall back to: the html layers (not the drawtext pane pill). */
export const FALLBACK_FONT_NOTE =
  'A family appended to the font stacks of the cards, the comparison text and the badges and chips, for glyphs the theme fonts lack; null: none. ' +
  'The pane pill and chip take it with labels.renderer html only: drawtext draws them in the label font alone.';
