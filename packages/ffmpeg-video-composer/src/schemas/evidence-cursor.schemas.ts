import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { CURSOR_FOLLOW, CURSOR_SKINS, CURSOR_SMOOTHING, CursorImageSkinSchema } from './layout-cursor.schemas';

// The keys of the `evidence.cursor` group: how the pointer a walkthrough or a compare pane draws from a side's
// recorded track looks. The template maps each one onto the layout's `cursor` (a compare pane's `panes[i].cursor`). Spread into the group of
// schemas/evidence.schemas.ts.

function group<T extends z.ZodRawShape>(shape: T, description: string) {
  return z.object(shape).partial().strict().describe(description);
}

export const CURSOR_SHAPE = {
  skin: z
    .union([z.enum(CURSOR_SKINS), CursorImageSkinSchema])
    .describe(
      'The pointer drawn: arrow (default), arrow-light (white on a dark rim), arrow-bold (larger, thick outline), ' +
        'arrow-sketch (pen strokes), hand, dot or ibeam; or your own image, { image, hotspot }: a PNG or still WebP; ' +
        'SVG refused; inside the project (relative to the content file, or to the project root in leclap.config.json), at most ' +
        '512 px a side and 1 MB, the hotspot [x, y] in its pixels.'
    ),
  follow: z
    .enum(CURSOR_FOLLOW)
    .describe(
      'pointer (default): always the skin. page: the page cursor the capture recorded picks it (the skin, the hand, ' +
        'the I-beam).'
    ),
  visible: z.boolean().describe('false: no cursor in any viewport, whatever the tracks (default true).'),
  synthesize: z
    .boolean()
    .describe(
      'true: a walkthrough viewport with focus steps and no cursor track gets a cursor made from them: it glides to ' +
        'each focus region, clicks it and rests. A recorded track always wins; a compare pane has no steps and ignores it ' +
        '(default false).'
    ),
  size: z.number().min(0.5).max(4).describe('Size factor (default 1: a little over an OS pointer).'),
  color: ColorToken.describe("Body colour of the pointer (default: the skin's own, #111111 for arrow)."),
  outline: ColorToken.describe(
    "Rim colour around the pointer and the ripple (default: the skin's own, #ffffff for arrow)."
  ),
  shadow: z.boolean().describe('A soft drop shadow under the pointer, not the ripple ring (default true).'),
  smoothing: z
    .enum(CURSOR_SMOOTHING)
    .describe('How softly the pointer glides: off (the recording as is), low, medium (default) or high.'),
  click: group(
    {
      effect: z.enum(['ripple', 'none']).describe('ripple (default): a ring at the hotspot; none: no ring.'),
      pressScale: z.number().min(0.5).max(1).describe('How small the pointer gets while pressed (default 0.85).'),
      color: ColorToken.describe('Colour of the ripple ring (default #7C83FD, the LeClap lavender).'),
    },
    'What a click shows.'
  ),
  idle: z
    .union([
      z.literal(false),
      group(
        {
          after: z.number().min(0.2).max(30).describe('Seconds without an event before it fades (default 1.5).'),
          fade: z.number().min(0).max(2).describe('Seconds of the fade (default 0.25).'),
        },
        'When the pointer hides.'
      ),
    ])
    .describe('Hide the pointer when it stops moving; false keeps it on.'),
  motionBlur: z
    .union([
      z.boolean(),
      group(
        {
          threshold: z
            .number()
            .min(2)
            .max(200)
            .describe('Output px per frame past which a move leaves a trail (default 12).'),
        },
        'The trail on fast moves.'
      ),
    ])
    .describe('A short trail of fading ghosts behind a fast move (default false).'),
  loop: z
    .union([
      z.boolean(),
      group(
        { duration: z.number().min(0.1).max(5).describe('Seconds of the glide back (default 0.6).') },
        'The glide back.'
      ),
    ])
    .describe('Glide the pointer back to where it began over the end of the clip, so the clip loops (default false).'),
  offset: z
    .number()
    .min(-2)
    .max(2)
    .describe(
      'Seconds added to every track event to line it up with the capture (default -0.04, measured for ' +
        'capture-cursor.mjs recordings).'
    ),
};
