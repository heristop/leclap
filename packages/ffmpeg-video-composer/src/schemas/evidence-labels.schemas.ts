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
export const BADGE_CASES = ['upper', 'none'] as const;
// A theme token or a plain #rrggbb: the html pill draws a colour with an @alpha suffix as black.
const BADGE_TEXT = /^(?:#[0-9a-fA-F]{6}|\$color\.[A-Za-z0-9_]+)$/;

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
      'tint (the default of the evidence shells) is a quiet pill, on the pane pill, the row and column labels and the intro card legend: ' +
        'the accent at 8 % behind the text, a 1 px accent hairline at 22 %, a dot, the label in the accent colour, ' +
        'about 0.8 of labels.size, and as wide as its text (labels.badgeWidth is then a minimum); solid is a square accent block with white text. ' +
        'The badge keys below change one value of the chosen style each.'
    ),
  badgeRadius: px(100)
    .nullable()
    .describe(
      'corner radius of the badge in px; null (default) keeps the radius of its style. Reaches the intro card legend only with badgeStyle tint.'
    ),
  badgeFill: z
    .number()
    .min(0)
    .max(1)
    .describe(
      'Opacity 0..1 of the accent behind the badge label: tint 0.08, solid 1. An accent layer at this opacity, never an @alpha colour, which the html pill draws as black.'
    ),
  badgeBorder: px(3).describe('Width in px of the accent hairline around the badge, 0..3: tint 1, solid 0.'),
  badgeBorderOpacity: z.number().min(0).max(1).describe('Opacity 0..1 of that hairline: tint 0.22, solid 1.'),
  badgeDot: z.boolean().describe('The accent dot before the badge label: tint true, solid false.'),
  badgeText: z
    .string()
    .regex(BADGE_TEXT, 'a colour token ($color.<name>) or #rrggbb, with no @alpha')
    .describe(
      'Colour of the badge label on both sides: a $color.<name> token or #rrggbb, with no @alpha. Default: the accent (tint) or white (solid).'
    ),
  badgePadding: px(32).describe('Horizontal padding in px each side of the badge label, 0..32 (default 14).'),
  badgeCase: z
    .enum(BADGE_CASES)
    .describe('upper sets the badge label in capitals (tint), none leaves it as written (solid).'),
  badgeTracking: z
    .number()
    .min(0)
    .max(0.3)
    .describe('Letter spacing of the badge label in em, 0..0.3: tint 0.08, solid 0.'),
  renderer: z
    .enum(LABEL_RENDERERS)
    .describe(
      'What draws the BEFORE / AFTER pill and its chip above each pane (labels.position pane, and a wipe): html (default) is an html layer ' +
        'that takes badgeStyle, badgeRadius, the badge keys (badgeFill to badgeTracking) and theme.fallbackFont and refuses a chip too long for its line (html_text_overflow); ' +
        "drawtext is the comparison layout's own label and chip, a square pill sized from an average glyph, which takes none of them " +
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
