import { z } from 'zod';
import { TEMPLATE_FONTS_MAX } from '../core/html/template-fonts';

// The prose of these schemas lives in config.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// A font face the template brings for its HTML layers (core/html/template-fonts.ts). Read locally or from a
// data URI, never fetched: a URL is refused here rather than at render time.
export const TemplateFontSchema = z
  .object({
    family: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[^,;{}"'<>]+$/, 'a font family name cannot contain , ; { } quotes or angle brackets'),
    src: z
      .string()
      .min(1)
      .refine((src) => !/^[a-z][a-z0-9+.-]*:\/\//i.test(src), {
        message: 'fonts are never fetched: src is a local path or a data: URI, not a URL',
      }),
    weight: z
      .number()
      .int()
      .min(100)
      .max(900)
      .multipleOf(100, { message: 'weight must be a multiple of 100' })
      .optional(),
    style: z.enum(['normal', 'italic']).optional(),
  })
  .strict();

export const TemplateFontsSchema = z.array(TemplateFontSchema).max(TEMPLATE_FONTS_MAX);
