import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { weight } from './evidence-brand.schemas';
import { WALKTHROUGH_SPRING_DAMPING } from './layout-walkthrough.schemas';

// The keys of the `evidence` block that lineage C brings (slate cards and their title slates, a heading line, the
// pane captions, a zoom and marks per pane), and the two enums the block switches looks with. Spread into the groups
// of schemas/evidence.schemas.ts.

function copy(max: number) {
  return z.string().max(max).nullable();
}

export const CARD_STYLES = ['card', 'kinetic', 'flat', 'document', 'slate'] as const;
export const LABEL_POSITIONS = ['pane', 'row', 'column', 'caption'] as const;
export const LANDSCAPE_LABEL_POSITIONS = ['pane', 'row', 'caption'] as const;
export const PORTRAIT_LABEL_POSITIONS = ['pane', 'column'] as const;

export type LabelPosition = (typeof LABEL_POSITIONS)[number];
export type LandscapeLabelPosition = (typeof LANDSCAPE_LABEL_POSITIONS)[number];
export type PortraitLabelPosition = (typeof PORTRAIT_LABEL_POSITIONS)[number];
export type LabelPositionInput =
  | LabelPosition
  | { landscape?: LandscapeLabelPosition; portrait?: PortraitLabelPosition };

/** The position one viewport draws: the key of its orientation, else the scalar when that orientation draws it, else 'pane'. */
export function labelPositionFor(
  position: LabelPositionInput | undefined,
  orientation: 'landscape' | 'portrait'
): LabelPosition {
  const drawn: readonly string[] = orientation === 'portrait' ? PORTRAIT_LABEL_POSITIONS : LANDSCAPE_LABEL_POSITIONS;

  if (typeof position === 'object') return position[orientation] ?? 'pane';

  return position !== undefined && drawn.includes(position) ? position : 'pane';
}

export const CARD_STYLE_NOTE =
  'card: one card that fades in; kinetic: the header rises, the ticket decodes, the rules draw, the headline ' +
  'cascades word by word, the rows rise, then a sheen crosses the card; flat: no card, the lines centred on the ' +
  'surface rise in one after the other, a short rule grows from the centre and the BEFORE and AFTER rows stack; ' +
  'document: no card, a header band (icon, product, kind) over a hairline, then the lines left-aligned, a short rule ' +
  'drawn from the left, the outro subtitle after a square mark; slate: a still page: the mark, the wordmark and the ' +
  'kind over a dashed rule, the headline, a brush mark, the summary, then a footer line and a tag.';

export const LABEL_POSITION_NOTE =
  'pane: badge and chip above the pane, title and description under it, the callout as a pill; row: badge and pane ' +
  'title on one row above the pane with the callout as text at its end, the description alone under the pane ' +
  '(landscape captures; portrait captures keep pane); column: badge, title, description and the callout as text in ' +
  'the columns beside portrait panes, the before column aligned towards its pane (portrait captures; landscape ' +
  'captures keep pane); caption: the badge as plain text above the pane, the pane title and its description, when ' +
  'given, under it (a landscape layout; portrait panes keep pane). An object picks one per orientation: landscape ' +
  'pane, row or caption, portrait pane or column; an orientation it leaves out keeps pane.';

export const SLATE_CARD_KEYS = {
  slates: z
    .boolean()
    .describe('slate cards: a title slate before each comparison: its viewport title over the summary.'),
  slateDuration: z.number().min(0.5).max(30).describe('Seconds of a title slate (default 3).'),
  marker: ColorToken.nullable().describe('slate cards: the brush mark under the headline; null: none.'),
  footer: copy(60).describe('slate cards: the line at the bottom left; null: none.'),
  tag: copy(40).describe('slate cards: the line at the bottom right, in theme.accent; null: none.'),
  wordmarkAccent: copy(24).describe('slate cards: the end of the wordmark, in theme.accent; null: none.'),
};

export const OUTRO_LENGTH_KEYS = {
  subtitle: copy(240).describe('The line under it: outro.subtitleLength characters at most.'),
  subtitleLength: z
    .number()
    .int()
    .min(20)
    .max(240)
    .describe('The most characters the outro subtitle may take (default 90): longer copy is refused.'),
};

export const HEADER_LINE_KEYS = {
  productSize: z.number().min(8).max(200).describe('Font size of the product name in px (default 22).'),
  productWeight: weight('Product name (default 500)'),
  productColor: ColorToken.describe('Colour of the product name; default: the ink colour.'),
  position: z
    .tuple([z.number().min(0).max(1280), z.number().min(0).max(1280)])
    .describe('[x, y] of the header line in px; default: beside the icon.'),
};

export const ZOOM_PANE_KEYS = {
  target: z
    .enum(['region', 'highlight'])
    .describe('region: the zoom region of the viewport, for both panes; highlight: each pane on its own highlight.'),
  delay: z
    .number()
    .min(0)
    .max(10)
    .describe('Seconds the hold shows the whole capture before the zoom, which then ramps in and out inside the hold.'),
  padding: z.number().min(0).max(400).describe('Px of the pane kept around the region; scale then caps the zoom.'),
  frame: z
    .enum(['capture', 'pane'])
    .describe('capture: zoom inside the capture; pane: zoom the whole pane, letterbox included.'),
};

/** The camera that follows the pointer, a walkthrough's or a comparison's, and its easing (layout-walkthrough.schemas.ts). */
export const ZOOM_FOLLOW_KEYS = {
  follow: z
    .enum(['region', 'cursor', 'before', 'after'])
    .describe(
      'What the zoom camera follows: region (default) the step regions or the zoom region; cursor the pointer. A ' +
        'walkthrough follows its pointer (its track, or the one synthesized from the steps) whatever motion.focus ' +
        'says: it pushes in at motion.zoom.scale (default 2) where the pointer dwells or clicks and pulls back after ' +
        'idle, and its step regions only lead a synthesized pointer. A comparison pane follows its own track (cursor), ' +
        'or both panes follow the before or the after one, and the camera stays on the whole capture through the ' +
        'hold. Without a cursor the steps or the region apply.'
    ),
  deadZone: z
    .number()
    .gt(0)
    .max(0.5)
    .describe(
      'follow cursor: how far the pointer moves from the window centre, a share of it, before the camera does (default 0.3).'
    ),
  idle: z
    .number()
    .gt(0)
    .max(10)
    .describe('follow cursor: seconds without a move or a click before the camera pulls back (default 1.5).'),
  minDwell: z
    .number()
    .gt(0)
    .max(5)
    .describe(
      'follow cursor: seconds of slow motion before the camera pushes in (default 0.4); a click pushes at once.'
    ),
  easing: z
    .enum(['ease', 'spring'])
    .describe(
      "How the camera that follows the cursor moves (a walkthrough's also on its steps): ease (default) or spring, which settles with under 3 % overshoot."
    ),
  damping: z
    .number()
    .min(WALKTHROUGH_SPRING_DAMPING.min)
    .max(WALKTHROUGH_SPRING_DAMPING.max)
    .describe('The spring damping ratio, 0.75 to 2 (default 0.8; from 1, no overshoot).'),
};

export const SPOTLIGHT_PANE_KEYS = {
  target: z
    .enum(['region', 'highlight'])
    .describe(
      'region: the spotlight region of the viewport, for both panes; highlight: each pane around its highlight.'
    ),
  follow: z.boolean().describe('Dim on the capture for the whole hold, moving with the zoom (no fade).'),
};

export const HIGHLIGHT_FOLLOW_KEYS = {
  follow: z
    .boolean()
    .describe('Draw the frame on the capture for the whole hold, square, moving with the zoom (no trace, no delay).'),
};
