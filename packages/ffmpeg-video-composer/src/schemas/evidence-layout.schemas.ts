import { z } from 'zod';
import { ColorToken } from './color-token.schemas';

// The keys of the `evidence.layout` group: the geometry of a comparison, and the keys a portrait viewport reads
// instead (`portrait`, built from the same fields: one range each). Spread into the group of
// schemas/evidence.schemas.ts.

function px(max: number) {
  return z.number().min(0).max(max);
}

const FIELDS = {
  orientation: z.enum(['auto', 'landscape', 'portrait']).describe('The shape of the panes; auto follows the captures.'),
  fit: z.enum(['contain', 'cover']).describe('contain keeps the whole capture; cover crops it.'),
  padding: px(400).describe('Side margin in px at 1280 wide.'),
  gap: px(400).describe('Px between the two panes.'),
  top: px(1000).describe('Px above the panes (header and labels).'),
  bottom: px(1000).describe('Px below the panes (titles and descriptions).'),
  labelHeight: px(400).describe('Height of the badge and chip band.'),
  paneRadius: px(64).describe('Corner radius of a pane.'),
  paneBorder: px(8).describe('A square border of this many px around each pane, in the hairline colour; 0: none.'),
  ring: px(8).describe('A ring, this many px wide, around each pane and its radius; 0: none.'),
  ringColor: ColorToken.nullable().describe(
    'The colour of the rings; null (default): each ring takes the accent of its side.'
  ),
};

/** The layout keys a portrait viewport reads from `layout.portrait` before the top-level ones. */
export const PORTRAIT_LAYOUT_KEYS = {
  top: true,
  bottom: true,
  padding: true,
  gap: true,
  paneRadius: true,
  paneBorder: true,
  ring: true,
  ringColor: true,
} as const;

export const LAYOUT_SHAPE = {
  ...FIELDS,
  screenRadius: px(64).describe(
    'Corner radius of the one screen of a walkthrough or of a sequence; default 0: square corners.'
  ),
  portrait: z
    .object(FIELDS)
    .pick(PORTRAIT_LAYOUT_KEYS)
    .partial()
    .strict()
    .describe(
      'The layout keys a portrait viewport reads instead of the top-level ones (top, bottom, padding, gap, paneRadius, paneBorder, ring, ringColor); a landscape viewport keeps the top-level values.'
    ),
};
