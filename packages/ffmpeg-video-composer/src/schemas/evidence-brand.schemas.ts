import { z } from 'zod';

// The brand pieces of the `evidence` block a lineage brings: a weight per text role, the logo beat that opens the
// video and the corner mark of the sections after it.

function px(max: number) {
  return z.number().min(0).max(max);
}

export function weight(role: string) {
  return z
    .number()
    .int()
    .min(100)
    .max(900)
    .describe(`${role} font weight; a family without that face draws the nearest one (CSS fallback).`);
}

const Point = z.tuple([z.number().min(-2000).max(4000), z.number().min(-2000).max(4000)]);

// The logo beat that opens the video (before the intro card): a logo animation centred on the surface, with its
// sound, then optionally its lockup taken apart: the wordmark fades out while the mark moves and shrinks into a
// corner, where the corner mark of the following sections takes over.
export const LogoBeatSchema = z
  .object({
    media: z.string().min(1).describe('The logo animation (gif, webm, apng) or still, centred on the surface.'),
    width: px(1280).describe('Its width in px (default 960).'),
    duration: z.number().min(0.5).max(10).describe('Seconds of the beat (default 4.2).'),
    until: z
      .number()
      .gt(0)
      .max(10)
      .nullable()
      .describe('Seconds the media plays before the lockup layers take over; null: the whole beat.'),
    audio: z.string().min(1).nullable().describe('A sound file played from the start of the beat; null: silent.'),
    volume: z
      .number()
      .min(0)
      .max(1)
      .optional()
      .describe("How loud `audio` plays, as a multiplier of the sound's own level (default 0.25, about -12 dB)."),
    text: z
      .object({
        image: z.string().min(1).describe('The lockup without its mark, drawn like the media.'),
        fade: z.number().gt(0).max(5).optional().describe('Seconds it fades out over, from `until` (default 0.3).'),
      })
      .strict()
      .nullable()
      .describe('The wordmark layer that fades out at `until`; null: none.'),
    mark: z
      .object({
        image: z.string().min(1).describe('The mark alone, square.'),
        from: Point.describe('Its top-left in px where the media leaves it.'),
        size: z.number().int().min(1).max(1280).describe('Its width in whole px there.'),
        to: Point.describe('Its top-left in px where it lands (the corner mark).'),
        scale: z.number().gt(0).max(10).optional().describe('Its scale once landed, against `size` (56 / 119 ≈ 0.47).'),
        move: z.number().gt(0).max(5).optional().describe('Seconds of the move, from `until` (default 0.6).'),
        opacity: z.number().min(0).max(1).optional().describe('Its opacity once landed (default 1).'),
      })
      .strict()
      .nullable()
      .describe('The mark layer that moves into the corner from `until`; null: none.'),
  })
  .partial()
  .required({ media: true })
  .strict()
  .describe('A logo beat before the intro card; null: none.');

export const CornerMarkSchema = z
  .object({
    url: z.string().min(1).describe('The image.'),
    position: Point.describe('Its top-left in px (default 32, 32).'),
    width: px(1280).describe('Its width in px (default 56).'),
    opacity: z.number().min(0).max(1).describe('Its opacity (default 1).'),
  })
  .partial()
  .required({ url: true })
  .strict()
  .nullable()
  .describe(
    'A mark drawn in every section but the logo beat (where cards.logoBeat lands its own); null: none. ' +
      'Use it with a logo beat in place of the watermark, which covers the whole video.'
  );
