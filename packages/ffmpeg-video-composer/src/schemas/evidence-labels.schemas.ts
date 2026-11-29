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

export const LABELS_SHAPE = {
  badges: z.boolean().describe('The BEFORE / AFTER badges.'),
  chips: z.boolean().describe('The chips next to the badges.'),
  size: z.number().min(8).max(200).describe('Badge font size in px.'),
  chipSize: z.number().min(8).max(200).describe('Chip font size in px.'),
  weight: weight('labels.position row or column: badge (default 400)'),
  badgeWidth: px(400).describe('labels.position row or column: width of the badge in px (default 96).'),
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
