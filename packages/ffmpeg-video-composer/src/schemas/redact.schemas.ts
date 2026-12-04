import { z } from 'zod';

// Capture-pixel rects a render pixelates (editor/presets/redact-chain.ts), as `{ x, y, w, h }` in the source
// video's own pixels, before any fit, scale or zoom.

export const REDACT_MAX_RECTS = 8;
export const REDACT_DEFAULT_BLOCK = 16;

export const RedactRectSchema = z
  .object({
    x: z.number().int().min(0).describe('Left edge, in source-video pixels.'),
    y: z.number().int().min(0).describe('Top edge, in source-video pixels.'),
    w: z.number().int().min(1).describe('Width, in source-video pixels.'),
    h: z.number().int().min(1).describe('Height, in source-video pixels.'),
  })
  .strict();

export const RedactListSchema = z
  .array(RedactRectSchema)
  .max(REDACT_MAX_RECTS)
  .describe(
    'Rects of the source video to pixelate, in its own pixels (at most 8). Rounded outward to even pixels. A rect that ' +
      'only partly overlaps the video is clamped to it; only a rect fully outside it, or a video of unknown ' +
      'size, stops the render.'
  );

export const RedactBlockSchema = z
  .number()
  .int()
  .min(4)
  .max(64)
  .describe(`Pixelation block size in source-video pixels (default ${REDACT_DEFAULT_BLOCK}).`);

export type RedactRect = z.infer<typeof RedactRectSchema>;
