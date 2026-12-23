import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { REDACT_MAX_RECTS, RedactBlockSchema } from './redact.schemas';
import { WalkthroughCursorSchema } from './layout-cursor.schemas';
import { FOCUS_LOOK_BOUNDS, FOCUS_LOOKS } from './focus-looks';

// The `walkthrough` section layout: one capture, shown whole in a pane of the section frame, as the evidence
// walkthrough shows it. Its prose lives in layout-walkthrough.docs.ts, attached by describeSchemaDocs()
// (schema-docs.ts) where a JSON schema is built. It plays for the section's own options.duration.

// The same rect as a comparison pane's `redact` (layout.schemas.ts), a schema of its own so each layout keeps
// its own prose.
const WalkthroughRedactRectSchema = z
  .object({
    x: z.number().int().min(0),
    y: z.number().int().min(0),
    w: z.number().int().min(1),
    h: z.number().int().min(1),
  })
  .strict();

const Dimension = z.number().positive();

// A step's region, in capture pixels (the probed capture, or the declared `size`).
const WalkthroughFocusRectSchema = z
  .object({
    x: z.number().min(0),
    y: z.number().min(0),
    w: z.number().min(1),
    h: z.number().min(1),
  })
  .strict();

/** The time a focus mark takes to ease in or glide at a step (CAPTION_FADE by default); it fades out in two thirds of it. */
export const WALKTHROUGH_FOCUS_RAMP = 0.3;
/** The zoom's own default: the camera takes a little longer than a mark to travel. */
export const WALKTHROUGH_ZOOM_RAMP = 0.4;

/** The most timed steps (a caption and a focus each) one walkthrough draws; four reads best in a short clip. */
export const WALKTHROUGH_MAX_STEPS = 12;

/** The spring's damping ratio: from 0.75 it overshoots under 3 % (core/motion/focus-easing.ts). */
export const WALKTHROUGH_SPRING_DAMPING = { min: 0.75, max: 2 } as const;

/**
 * How a camera that follows the cursor reads it, and how its moves ease: the walkthrough's and a comparison's. Fresh
 * schemas on each call, so each layout attaches its own prose.
 */
export function followTuning() {
  return {
    deadZone: z.number().gt(0).max(0.5).optional(),
    idle: z.number().gt(0).max(10).optional(),
    minDwell: z.number().gt(0).max(5).optional(),
    easing: z.enum(['ease', 'spring']).optional(),
    damping: z.number().min(WALKTHROUGH_SPRING_DAMPING.min).max(WALKTHROUGH_SPRING_DAMPING.max).optional(),
  };
}

const WalkthroughFocusSchema = z
  .object({
    style: z.enum(['highlight', 'spotlight', 'zoom']),
    steps: z
      .array(z.object({ at: z.number().min(0), rect: WalkthroughFocusRectSchema.optional() }).strict())
      .min(1)
      .max(WALKTHROUGH_MAX_STEPS),
    ramp: z.number().gt(0).max(2).optional(),
    color: ColorToken.optional(),
    thickness: z.number().min(1).max(32).optional(),
    dim: z.number().gt(0).lt(1).optional(),
    scale: z.number().min(1).max(4).optional(),
    padding: z.number().min(0).max(400).optional(),
    follow: z.enum(['region', 'cursor']).optional(),
    ...followTuning(),
    look: z.enum(FOCUS_LOOKS).optional(),
    desaturate: z.number().min(0).max(1).optional(),
    radius: z.number().min(FOCUS_LOOK_BOUNDS.radius.min).max(FOCUS_LOOK_BOUNDS.radius.max).optional(),
    feather: z.number().min(FOCUS_LOOK_BOUNDS.feather.min).max(FOCUS_LOOK_BOUNDS.feather.max).optional(),
    glide: z.boolean().optional(),
    ring: z
      .object({
        width: z.number().min(FOCUS_LOOK_BOUNDS.ringWidth.min).max(FOCUS_LOOK_BOUNDS.ringWidth.max).optional(),
        color: ColorToken.optional(),
        glow: z.number().min(0).max(1).optional(),
        delay: z.number().min(FOCUS_LOOK_BOUNDS.ringDelay.min).max(FOCUS_LOOK_BOUNDS.ringDelay.max).optional(),
      })
      .strict()
      .optional(),
    lift: z
      .object({
        scale: z.number().min(FOCUS_LOOK_BOUNDS.liftScale.min).max(FOCUS_LOOK_BOUNDS.liftScale.max).optional(),
        shadow: z.number().min(0).max(1).optional(),
      })
      .strict()
      .optional(),
    settle: z.number().min(0).max(1).optional(),
  })
  .strict();

export const WalkthroughLayoutSchema = z
  .object({
    type: z.literal('walkthrough'),
    source: z.string().min(1),
    trim: z
      .object({ from: z.number().min(0) })
      .strict()
      .optional(),
    size: z.tuple([Dimension, Dimension]).optional(),
    redact: z.array(WalkthroughRedactRectSchema).max(REDACT_MAX_RECTS).optional(),
    // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
    redactBlock: RedactBlockSchema.clone().optional(),
    geometry: z
      .object({
        padding: z.number().min(0).max(400).optional(),
        top: z.number().min(0).max(1000).optional(),
        bottom: z.number().min(0).max(1000).optional(),
        pane: z.tuple([Dimension, Dimension]).optional(),
        letterbox: ColorToken.optional(),
        radius: z.number().min(0).max(64).optional(),
      })
      .strict()
      .optional(),
    focus: WalkthroughFocusSchema.optional(),
    cursor: WalkthroughCursorSchema.optional(),
  })
  .strict();

export type WalkthroughLayout = z.infer<typeof WalkthroughLayoutSchema>;
