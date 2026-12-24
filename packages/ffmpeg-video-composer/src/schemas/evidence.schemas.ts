import { z } from 'zod';
import { describeSchemaDocs } from './schema-docs';
import { ColorToken } from './color-token.schemas';
import { TransitionSchema } from './effects.schemas';
import { WatermarkSchema } from './global.schemas';
import { SlowmoFactorSchema } from './layout.schemas';
import { RedactBlockSchema } from './redact.schemas';
import { CURSOR_SHAPE } from './evidence-cursor.schemas';
import { MUSIC_GROUP } from './evidence-music.schemas';
import { FRAME_TRACES, STROKE_CONTRASTS, STROKE_EXITS } from './graphics-stroke.schemas';
import { TemplateFontsSchema } from './template-fonts.schemas';
import { timeValue } from './time.schemas';
import { CornerMarkSchema, LogoBeatSchema, weight } from './evidence-brand.schemas';
import { FALLBACK_FONT_NOTE, FontFamily } from './evidence-font.schemas';
import { EvidencePosterSchema } from './evidence-poster.schemas';
import { LABELS_SHAPE } from './evidence-labels.schemas';
import { LAYOUT_SHAPE } from './evidence-layout.schemas';
import { WIPE_MOTION_KEYS } from './evidence-wipe.schemas';
import { SPOTLIGHT_LOOK_KEYS } from './evidence-spotlight.schemas';
import {
  CARD_STYLES,
  CARD_STYLE_NOTE,
  HEADER_LINE_KEYS,
  HIGHLIGHT_FOLLOW_KEYS,
  LABEL_POSITIONS,
  OUTRO_LENGTH_KEYS,
  SLATE_CARD_KEYS,
  SPOTLIGHT_PANE_KEYS,
  ZOOM_FOLLOW_KEYS,
  ZOOM_PANE_KEYS,
} from './evidence-slate.schemas';

export { CARD_STYLES, LABEL_POSITIONS };

// The `evidence` block of `leclap.config.json`: the house style of a repository's evidence videos, read by the
// `evidence` template as the `evidence` merged scope (core/scopes.ts). Every key is optional: what a project
// leaves out keeps the template's default, and the content file of one render may override any of it. `null`
// switches a piece off. The JSON Schemas shipped next to the template are generated from this file.

function copy(max: number) {
  return z.string().max(max).nullable();
}

function px(max: number, min = 0) {
  return z.number().min(min).max(max);
}

function group<T extends z.ZodRawShape>(shape: T, description: string) {
  return z.object(shape).partial().strict().describe(description);
}

const SideSchema = group(
  {
    badge: copy(8).describe('The badge of the side (BEFORE / AFTER); null hides it.'),
    chip: copy(48).describe('What the side is (Merge base / This branch); null hides it.'),
  },
  'The copy of one side.'
);

const BACKDROP_NOTE =
  'An image behind every section, resolved like brand.icon (under the assets directory). It covers the frame, cropped ' +
  'around its centre and never stretched. Panels keep theme.card; the logo beat and the sections of the content keep ' +
  'their own background. Default null: theme.surface alone.';

export const EvidenceConfigSchema = group(
  {
    fps: z.number().int().min(1).max(60).describe('Frame rate of the video.'),
    transition: TransitionSchema.describe('The transition between the cards and the comparisons.'),
    watermark: WatermarkSchema.partial()
      .nullable()
      .describe('The watermark over the whole video; its url defaults to brand.logo. null, or no url: no watermark.'),
    bumper: z.boolean().describe('Close the video on the logo bumper.'),
    cornerMark: CornerMarkSchema,
    poster: EvidencePosterSchema,
    fonts: TemplateFontsSchema.describe('Font files the video brings (family, src); found in the font directories.'),
    intro: group(
      {
        headline: copy(40).describe('The headline of the intro card.'),
        kind: copy(24).describe('The small line above the headline (EVIDENCE).'),
      },
      'The copy of the intro card.'
    ),
    outro: group(
      {
        headline: copy(40).describe('The headline of the outro card.'),
        ...OUTRO_LENGTH_KEYS,
        signature: copy(60).describe('The signature at the bottom of the outro; null hides it.'),
        summary: z.boolean().describe('Repeat the summary under the outro headline.'),
        kind: copy(24).describe('The small line of the outro (REVIEW FOCUS); default: intro.kind.'),
      },
      'The copy of the outro card.'
    ),
    sides: group({ before: SideSchema, after: SideSchema }, 'The badge and chip of each side.'),
    layout: group(LAYOUT_SHAPE, 'The geometry of a comparison.'),
    theme: group(
      {
        surface: ColorToken.describe('Background of the video.'),
        backdrop: z.string().nullable().describe(BACKDROP_NOTE),
        letterbox: ColorToken.describe('Behind a capture that does not fill its pane.'),
        ink: ColorToken.describe('Main text.'),
        inkSubtle: ColorToken.describe('Secondary text.'),
        inkFaint: ColorToken.describe('The meta line of the header (header.meta); default: the muted colour.'),
        hairline: ColorToken.describe('Rules and the card border.'),
        card: ColorToken.describe('Background of the intro and outro cards.'),
        before: ColorToken.describe('Accent of the before side.'),
        after: ColorToken.describe('Accent of the after side.'),
        neutral: ColorToken.describe('The ticket.'),
        onAccent: ColorToken.describe('Text drawn on an accent.'),
        accent: ColorToken.describe('slate cards and the heading line: the accent of the wordmark end and the tag.'),
        displayFont: FontFamily.describe('Headlines and titles.'),
        bodyFont: FontFamily.describe('Descriptions, summaries and callouts.'),
        monoFont: FontFamily.describe('The ticket and the small meta lines.'),
        labelFont: FontFamily.describe('The badges and chips of the panes.'),
        fallbackFont: FontFamily.nullable().describe(FALLBACK_FONT_NOTE),
        introGlow: ColorToken.describe('The glow behind the intro card (cards.glow), with its alpha: #7c83fd29.'),
        outroGlow: ColorToken.describe('The glow behind the outro card (cards.glow).'),
      },
      'Colours and font families; a colour left out follows the theme of the template (light or dark).'
    ),
    cards: group(
      {
        intro: z.boolean().describe('Open on the intro card.'),
        introDuration: z.number().min(0.5).max(30).describe('Seconds of the intro card.'),
        outro: z.boolean().describe('Close on the outro card.'),
        outroDuration: z.number().min(0.5).max(30).describe('Seconds of the outro card.'),
        kindLine: z.boolean().describe('The top line of the intro: kind and ticket.'),
        rows: z.boolean().describe('The BEFORE and AFTER rows of the intro.'),
        radius: px(64).describe('Corner radius of the card.'),
        border: px(16).describe('Border of the card in px.'),
        style: z.enum(CARD_STYLES).describe(CARD_STYLE_NOTE),
        headlineWeight: weight('Headline (default 500)'),
        summaryWeight: weight('Summary and subtitle (default 400)'),
        ticketWeight: weight('Ticket and kind line (default 400)'),
        badgeWeight: weight('Intro badge (default 400)'),
        logoBeat: LogoBeatSchema.nullable(),
        mark: z.string().nullable().describe('kinetic and slate cards: the image before the wordmark; null: none.'),
        wordmark: copy(24).describe('kinetic and slate cards: the name beside the mark; null: none.'),
        ...SLATE_CARD_KEYS,
        headlineGradient: z
          .array(ColorToken)
          .min(2)
          .max(4)
          .nullable()
          .describe('kinetic cards: the headline filled with these colours, left to right; null: the ink colour.'),
        glow: z.boolean().describe('A soft glow behind the cards (theme.introGlow, theme.outroGlow).'),
        sheen: z.boolean().describe('kinetic cards: a light sweeps across each card once it is in place.'),
      },
      'The intro and outro cards.'
    ),
    header: group(
      {
        show: z.boolean().describe('The header above each comparison.'),
        icon: z.string().nullable().describe('The icon file; default brand.icon. null: no icon.'),
        iconSize: px(200).describe('Width of the icon in px.'),
        product: copy(40).describe('The product name; null hides it.'),
        ticket: z.boolean().describe('Show the ticket.'),
        viewport: z.boolean().describe('Show the name of the viewport.'),
        signature: copy(60).describe('A line at the right of the header (Made with LeClap); null: none.'),
        band: z
          .boolean()
          .describe('One row across the top: icon, product and ticket at the left, a hairline under it.'),
        meta: z
          .boolean()
          .describe(
            'The viewport line at the right of the header: its name in capitals, its width x height when the ' +
              'viewport gives them, and the two badges (MOBILE 393x851 · BEFORE / AFTER).'
          ),
        ...HEADER_LINE_KEYS,
      },
      'The header of a comparison.'
    ),
    labels: group(LABELS_SHAPE, 'The badge and chip above each pane.'),
    text: group(
      {
        show: z.boolean().describe('The title and description under each pane.'),
        titleSize: z.number().min(8).max(200).describe('Title font size in px.'),
        titleLeading: z.number().min(8).max(300).describe('Title line height in px.'),
        titleLines: z.number().int().min(1).max(6).describe('Lines a title may take.'),
        descSize: z.number().min(8).max(200).describe('Description font size in px.'),
        descLeading: z.number().min(8).max(300).describe('Description line height in px.'),
        descLines: z.number().int().min(1).max(12).describe('Lines a description may take.'),
        descWeight: z.number().int().min(100).max(900).describe('Description font weight (300 is Light).'),
        wrap: z.enum(['balance', 'wrap']).describe('Line breaks of titles and descriptions: even, or filled first.'),
        titleWeight: weight('Pane title (default 500, 400 in the label row)'),
        descGap: px(200).describe('labels.position row: px between the pane and its description (default 11).'),
      },
      'The title and description of each pane.'
    ),
    highlight: group(
      {
        show: z.boolean().describe('Frame the changed region during the hold.'),
        thickness: z.number().min(1).max(32).describe('Stroke of the frame in px.'),
        radius: px(64).describe('Corner radius of the frame.'),
        clearance: px(64).describe('Px between the region and the frame.'),
        paneInset: px(64, -64).describe(
          'Px of the frame outer edge from the pane edge (default 0); negative runs past.'
        ),
        delay: z.number().min(0).max(5).describe('Seconds after the hold starts before the frame draws.'),
        trace: z.enum(FRAME_TRACES).describe('How the frame appears.'),
        exit: z.enum(STROKE_EXITS).describe('How the frame leaves.'),
        contrast: z
          .enum(STROKE_CONTRASTS)
          .describe('shadow keeps the frame readable on any capture; none draws it bare.'),
        beforeColor: ColorToken.describe('Frame colour on the before side.'),
        afterColor: ColorToken.describe('Frame colour on the after side.'),
        ...HIGHLIGHT_FOLLOW_KEYS,
      },
      'The frame around the changed region.'
    ),
    callout: group(
      {
        show: z.boolean().describe('The callout pill shown during the hold.'),
        fade: z.number().min(0).max(2).describe('Seconds of its fade in and out.'),
        lines: z.number().int().min(1).max(4).describe('Lines it may take.'),
        fontSize: z.number().min(8).max(200).describe('Font size in px.'),
        radius: px(64).describe('Corner radius of the pill.'),
        delay: z
          .number()
          .min(0)
          .max(5)
          .describe('labels.position row: seconds after the hold starts before the callout fades in.'),
        weight: weight('Callout (default 500, 400 in the label row)'),
        markSize: z
          .number()
          .min(4)
          .max(64)
          .describe('labels.position row or column: side of the square of the callout.'),
        markStroke: z.number().min(1).max(16).describe('labels.position row or column: its stroke in px (default 2).'),
        top: z
          .number()
          .min(-40)
          .max(40)
          .describe('labels.position row: px from the top of the row to the callout (default 2).'),
      },
      'The callout of each pane.'
    ),
    audio: group(
      {
        clap: group(
          {
            at: timeValue(z.number().min(0)).describe('When in the intro card: seconds or a reference ("end - 1").'),
            volume: z.number().min(0).max(2).describe('Its volume, 1 as recorded.'),
          },
          'A clap on the intro card; null: none.'
        ).nullable(),
      },
      'Sound effects: the video has no music unless `music` names a bed.'
    ),
    music: MUSIC_GROUP,
    motion: group(
      {
        hold: z
          .number()
          .gt(0)
          .max(10)
          .nullable()
          .describe('Seconds a comparison freezes on the change; null: no hold.'),
        zoom: group(
          {
            ramp: z.number().min(0).max(5).describe('Seconds of the zoom in and out.'),
            scale: z.number().min(1).max(4).nullable().describe('Zoom factor; null fits the region.'),
            mode: z
              .enum(['focus', 'overview-then-focus'])
              .describe('Zoom straight in, or show the whole capture first.'),
            ...ZOOM_PANE_KEYS,
            ...ZOOM_FOLLOW_KEYS,
          },
          'The zoom on a viewport that gives a zoom region, and the camera of a walkthrough.'
        ).nullable(),
        slowmo: group(
          {
            factor: SlowmoFactorSchema.describe('Playback speed of the slow passage: 0.5 is half speed; not 1.'),
          },
          'The slow motion of a viewport that gives a slowmo window.'
        ).nullable(),
        spotlight: group(
          {
            dim: z
              .number()
              .gt(0)
              .lt(1)
              .describe('Darkness around the region (the walkthrough look gives it if unset).'),
            color: ColorToken.describe('Colour of the dimming.'),
            ...SPOTLIGHT_PANE_KEYS,
            ...SPOTLIGHT_LOOK_KEYS,
          },
          'The spotlight of a viewport that gives a spotlight region. null switches off that comparison spotlight only: ' +
            'the walkthrough spotlight (motion.focus) keeps its dim and colour; set motion.focus to highlight to avoid it.'
        ).nullable(),
        focus: z
          .enum(['highlight', 'spotlight', 'zoom'])
          .describe(
            'How a walkthrough points at the region of each step that gives a focus: spotlight (the default) dims the ' +
              'rest of the capture, by motion.spotlight.dim in motion.spotlight.color, around a hole that eases in with ' +
              'the caption and glides to the next region; highlight frames it with a box in highlight.afterColor and ' +
              'highlight.thickness that does the same; zoom moves a camera onto the region over motion.zoom.ramp ' +
              '(default 0.4 s) at motion.zoom.scale, then on to the next region, back to the whole capture at a step ' +
              'without one.'
          ),
        wipe: group(WIPE_MOTION_KEYS, 'The wipe of a viewport with reveal "wipe": a shadow always rides its edge.'),
      },
      'Timing defaults: a viewport says where, the house says how. null switches one off everywhere.'
    ),
    redact: group(
      { block: RedactBlockSchema },
      'The pixelation of the regions a viewport side gives in redact: the house says how coarse.'
    ),
    cursor: group(
      CURSOR_SHAPE,
      'The pointer a walkthrough or a compare pane draws from the track a viewport side gives in cursor: the house says how it looks.'
    ),
  },
  'The house style of the evidence videos of a project.'
);

export type EvidenceConfig = z.infer<typeof EvidenceConfigSchema>;

/** The JSON Schema of the `evidence` block, generated from the schema that validates it. */
export function evidenceConfigJsonSchema(): Record<string, unknown> {
  describeSchemaDocs();

  return z.toJSONSchema(EvidenceConfigSchema, { unrepresentable: 'any', io: 'input' });
}
