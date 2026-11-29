import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { timeValue } from './time.schemas';
import { weight } from './evidence-brand.schemas';

// The poster of the `evidence` block: the plain bar or the player mock, its look typed key by key. The bar is
// always the template's own markup; the project and the content only choose it and set these values.

export const POSTER_STYLES = ['bar', 'player'] as const;

function px(max: number) {
  return z.number().min(0).max(max);
}

const FontFamily = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[^,;{}"'<>]+$/, 'a font family name');

function group<T extends z.ZodRawShape>(shape: T, description: string) {
  return z.object(shape).partial().strict().describe(description);
}

export const EvidencePosterSchema = group(
  {
    at: timeValue(z.number().min(0)).describe('The moment of the poster; default: the first hold.'),
    bar: z.boolean().describe('Draw the bar under the poster.'),
    style: z
      .enum(POSTER_STYLES)
      .describe(
        'bar: the file name and the duration; player: a video player mock, a play disc, the name, duration ' +
          'and size, a track at the poster moment and a DOWNLOAD MP4 label, drawn in poster.player.'
      ),
    player: group(
      {
        background: ColorToken.describe('Background of the bar.'),
        line: ColorToken.describe('The rule above it, the track and the sprockets.'),
        ink: ColorToken.describe('The title and the playhead.'),
        meta: ColorToken.describe('The name, duration and size line.'),
        accent: ColorToken.describe('The played part of the track and the DOWNLOAD MP4 label.'),
        disc: z.array(ColorToken).length(2).describe('The play disc, left to right (twice the same: solid).'),
        glyph: ColorToken.describe('The play triangle.'),
        triangle: z
          .array(px(56))
          .length(4)
          .describe('The triangle in the 56 px disc: left x, top y, tip x, bottom y (the tip at y 28).'),
        holes: ColorToken.describe('The sprocket holes around the track (transparent: none).'),
        titleFont: FontFamily.describe('Face of the title.'),
        titleWeight: weight('Title (default 500)'),
        titleLeading: px(88).describe('Line height of the title in px (default 32).'),
        metaFont: FontFamily.describe('Face of the name, duration and size.'),
        metaWeight: weight('Name, duration and size (default 400)'),
        metaLeading: px(88).describe('Line height of the name, duration and size in px (default 22).'),
        metaGap: px(40).describe('Px around the dots between name, duration and size.'),
        labelFont: FontFamily.describe('Face of DOWNLOAD MP4.'),
        labelWeight: weight('DOWNLOAD MP4 (default 500)'),
        arrow: z.boolean().describe('A download arrow before the label (the label is centred without it).'),
      },
      'poster.style player: its colours and faces.'
    ),
  },
  'The poster written with --poster.'
);
