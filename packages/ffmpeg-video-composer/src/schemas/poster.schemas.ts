import { z } from 'zod';
import { timeValue } from './time.schemas';

// The prose of these schemas lives in config.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// The poster: the still `leclap render --poster` writes next to the video as a WebP. `at` picks the
// moment (seconds or a time reference on the whole video); the footer is an HTML strip stacked under the
// frame, rasterised like an HTML layer. Footer placeholders: {{ poster.name }}, {{ poster.duration }}
// (m:ss), {{ poster.megabytes }}, {{ poster.progress }} (0..1).

export const PosterFooterSchema = z
  .object({
    html: z.string(),
    css: z.string().optional(),
    height: z.number().int().min(0).max(400),
  })
  .strict();

export const PosterSchema = z
  .object({
    at: timeValue(z.number().min(0)).optional(),
    footer: PosterFooterSchema.optional(),
  })
  .strict();

export type Poster = z.infer<typeof PosterSchema>;
