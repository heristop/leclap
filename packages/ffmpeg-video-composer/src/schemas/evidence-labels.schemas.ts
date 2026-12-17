import { z } from 'zod';
import { weight } from './evidence-brand.schemas';
import {
  LABEL_POSITIONS,
  LABEL_POSITION_NOTE,
  LANDSCAPE_LABEL_POSITIONS,
  PORTRAIT_LABEL_POSITIONS,
} from './evidence-slate.schemas';

// The keys of the `evidence.labels` group: the badge and chip of each pane, where the pane labels draw
// (`position`, per orientation) and which side of a phone its copy column takes (`columnSide`). Spread into the
// group of schemas/evidence.schemas.ts.

function px(max: number) {
  return z.number().min(0).max(max);
}

export const COLUMN_SIDES = ['outer', 'right'] as const;
export const LABEL_RENDERERS = ['html', 'drawtext'] as const;

export const LABELS_SHAPE = {
  badges: z.boolean().describe('The BEFORE / AFTER badges.'),
  chips: z.boolean().describe('The chips next to the badges.'),
  size: z.number().min(8).max(200).describe('Badge font size in px.'),
  chipSize: z.number().min(8).max(200).describe('Chip font size in px.'),
  weight: weight('labels.position row or column: badge (default 400)'),
  badgeWidth: px(400).describe('labels.position row or column: width of the badge in px (default 96).'),
  badgeStyle: z
    .enum(['solid', 'tint'])
    .describe(
      'solid (default) is a square accent block with white text; tint is a quiet pill, on the intro card legend and the row and column labels: ' +
        'the accent at 8 % behind the text, a 1 px accent hairline at 22 %, a dot, the label in the accent colour, ' +
        'about 0.8 of labels.size, and as wide as its text (labels.badgeWidth is then a minimum).'
    ),
  badgeRadius: px(100)
    .nullable()
    .describe(
      'corner radius of the badge in px; null (default) keeps the radius of its style. Reaches the intro card legend only with badgeStyle tint.'
    ),
  renderer: z
    .enum(LABEL_RENDERERS)
    .describe(
      'What draws the BEFORE / AFTER pill and its chip above each pane (labels.position pane, and a wipe): html (default) is an html layer ' +
        'that takes badgeStyle, badgeRadius and theme.fallbackFont and refuses a chip too long for its line (html_text_overflow); ' +
        "drawtext is the comparison layout's own label and chip, a square pill sized from an average glyph, which takes none of the three " +
        'and refuses a long chip as label_overflow. The row, column and caption labels are html either way.'
    ),
  gap: px(200).describe('labels.position row: px between the row and the pane (default 16).'),
  position: z
    .union([
      z.enum(LABEL_POSITIONS),
      z
        .object({ landscape: z.enum(LANDSCAPE_LABEL_POSITIONS), portrait: z.enum(PORTRAIT_LABEL_POSITIONS) })
        .partial()
        .strict(),
    ])
    .describe(LABEL_POSITION_NOTE),
  columnSide: z
    .enum(COLUMN_SIDES)
    .describe(
      'labels.position column: outer (default) puts each copy column on the outer side of its phone; right puts each phone at the left of its half, its column at its right, text left-aligned.'
    ),
};
