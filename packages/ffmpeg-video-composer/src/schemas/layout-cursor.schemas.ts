import { z } from 'zod';
import { ColorToken } from './color-token.schemas';

// The `cursor` of a `walkthrough` layout: a pointer drawn over the capture from a recorded track. Its prose lives in
// layout-walkthrough.docs.ts, attached by describeSchemaDocs() (schema-docs.ts) where a JSON schema is built.

export const CURSOR_TRACK_VERSION = 1;
export const CURSOR_MAX_EVENTS = 5000;
/** The page cursors a track records that draw a skin of their own; `arrow` draws the chosen one. */
const PAGE_SKINS = ['hand', 'ibeam', 'grab', 'grabbing', 'crosshair', 'not-allowed', 'resize-x', 'resize-y'] as const;
export const CURSOR_SKINS = [
  'arrow',
  'arrow-light',
  'arrow-bold',
  'arrow-round',
  'arrow-sketch',
  'dot',
  'touch',
  ...PAGE_SKINS,
] as const;
export const CURSOR_SMOOTHING = ['off', 'low', 'medium', 'high'] as const;
/** The page cursor a recorder saw at an event: an arrow, or one of the skins of its own. */
export const CURSOR_KINDS = ['arrow', ...PAGE_SKINS] as const;
export type CursorKind = (typeof CURSOR_KINDS)[number];
export const CURSOR_FOLLOW = ['pointer', 'page'] as const;

const Dimension = z.number().positive().max(16_384);
/** A day of capture: anything later only overflows the per-frame expressions. */
const CURSOR_MAX_T = 86_400;
const Coordinate = z.number().min(-100_000).max(100_000);

const CursorEventSchema = z
  .object({
    t: z.number().min(0).max(CURSOR_MAX_T),
    x: Coordinate,
    y: Coordinate,
    type: z.enum(['move', 'down', 'up']),
    // From this event on (until the next one that names one), the page showed this cursor.
    kind: z.enum(CURSOR_KINDS).optional(),
  })
  .strict();

export type CursorEvent = z.infer<typeof CursorEventSchema>;

/** Why well-shaped events cannot be drawn (time going back, an unpaired press), or null. */
export function cursorEventsProblem(events: readonly CursorEvent[]): string | null {
  let pressed = false;

  for (const [index, event] of events.entries()) {
    if (index > 0 && event.t < events[index - 1].t) {
      return `events[${index}] (t=${event.t}) comes before events[${index - 1}] (t=${events[index - 1].t})`;
    }

    if (event.type === 'down' && pressed) return `events[${index}] is a down while the button is already down`;

    if (event.type === 'up' && !pressed) return `events[${index}] is an up with no down before it`;

    if (event.type !== 'move') pressed = event.type === 'down';
  }

  return pressed ? 'the last down is never released' : null;
}

/** The track file a capture script writes: seconds from the start of the capture, capture pixels. */
export const CursorTrackSchema = z
  .object({
    version: z.literal(CURSOR_TRACK_VERSION),
    size: z.tuple([Dimension, Dimension]),
    events: z.array(CursorEventSchema).max(CURSOR_MAX_EVENTS),
  })
  .strict()
  .superRefine((track, ctx) => {
    const problem = cursorEventsProblem(track.events);

    // The finding's own code (services/validation/zod-findings.ts reads `params.code`).
    if (problem) ctx.addIssue({ code: 'custom', message: problem, params: { code: 'cursor_track_unreadable' } });
  });

export type CursorTrack = z.infer<typeof CursorTrackSchema>;

/** The largest side of a cursor image the host may load, in pixels (the hotspot is read in its pixels). */
export const CURSOR_IMAGE_MAX_SIDE = 512;
// Raster only: an SVG is never parsed for a cursor, by its extension or its data URL type.
const NOT_SVG = /\.svgz?(?:[?#].*)?$|^data:image\/svg/i;

/**
 * A project's own cursor: a PNG or WebP image the host loaded (ProjectConfig.cursorImages, by this string; the engine
 * never opens it), with its hotspot in image pixels.
 */
export const CursorImageSkinSchema = z
  .object({
    image: z
      .string()
      .min(1)
      .max(1024)
      .refine((image) => !NOT_SVG.test(image), { message: 'a cursor image is a PNG or a still WebP, not an SVG' })
      .describe('A PNG or still WebP the host loaded, by this string; SVG refused.'),
    hotspot: z.tuple([z.number().min(0).max(CURSOR_IMAGE_MAX_SIDE), z.number().min(0).max(CURSOR_IMAGE_MAX_SIDE)]),
  })
  .strict();

// A fresh schema per call: a walkthrough's cursor and a comparison pane's carry their own prose (schema-docs.ts
// attaches it per schema object).
function cursorSchema() {
  return z
    .object({
      // A track the host loaded, by the string it is known by (ProjectConfig.cursorTracks), or the track itself.
      track: z.union([z.string().min(1), CursorTrackSchema]),
      visible: z.boolean().optional(),
      offset: z.number().min(-2).max(2).optional(),
      skin: z.union([z.enum(CURSOR_SKINS), CursorImageSkinSchema]).optional(),
      follow: z.enum(CURSOR_FOLLOW).optional(),
      size: z.number().min(0.5).max(4).optional(),
      color: ColorToken.optional(),
      outline: ColorToken.optional(),
      shadow: z.boolean().optional(),
      smoothing: z.enum(CURSOR_SMOOTHING).optional(),
      click: z
        .object({
          effect: z.enum(['ripple', 'none']).optional(),
          pressScale: z.number().min(0.5).max(1).optional(),
          color: ColorToken.optional(),
          // A soft click on each press: generated, never a file.
          sound: z
            .union([z.boolean(), z.object({ volume: z.number().min(0.01).max(1).optional() }).strict()])
            .optional(),
        })
        .strict()
        .optional(),
      loop: z.union([z.boolean(), z.object({ duration: z.number().min(0.1).max(5).optional() }).strict()]).optional(),
      // Fast moves leave a short trail of fading ghosts; `threshold` is the speed (output px per frame) it starts at.
      motionBlur: z
        .union([z.boolean(), z.object({ threshold: z.number().min(2).max(200).optional() }).strict()])
        .optional(),
      idle: z
        .union([
          z.literal(false),
          z
            .object({ after: z.number().min(0.2).max(30).optional(), fade: z.number().min(0).max(2).optional() })
            .strict(),
        ])
        .optional(),
    })
    .strict();
}

// A walkthrough's cursor may be made from the focus steps (`synthesize`), so it needs a track only when it does not.
export const WalkthroughCursorSchema = (() => {
  const shape = cursorSchema();

  return shape
    .extend({
      track: shape.shape.track.optional(),
      synthesize: z.boolean().optional(),
    })
    .strict()
    .refine((cursor) => cursor.track !== undefined || cursor.synthesize === true, {
      message: 'a cursor needs a `track`, or `synthesize: true` to make one from the focus steps',
      path: ['track'],
    });
})();
/** The cursor of a comparison pane (`panes[i].cursor`): the same keys, with a track (a pane has no steps). */
export const PaneCursorSchema = cursorSchema()
  .extend({
    // What the pointer does while the pane's hold freezes the picture: stays on it (the default), or fades out.
    hold: z.enum(['keep', 'fade']).optional(),
  })
  .strict();

export type WalkthroughCursor = z.infer<typeof WalkthroughCursorSchema>;
