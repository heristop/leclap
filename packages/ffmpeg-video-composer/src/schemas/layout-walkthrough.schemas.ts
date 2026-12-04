import { z } from 'zod';
import { ColorToken } from './color-token.schemas';
import { REDACT_MAX_RECTS, RedactBlockSchema } from './redact.schemas';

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
      })
      .strict()
      .optional(),
  })
  .strict();

export type WalkthroughLayout = z.infer<typeof WalkthroughLayoutSchema>;
