import { z } from 'zod';
import { TimeNameSchema, TimeRefSchema } from './time.schemas';
import type { PartialValue } from '../core/partial-variables';

// The prose of these schemas lives in partial.docs.ts, attached by describeSchemaDocs() (schema-docs.ts)
// where a JSON schema is built: the browser validates with the schemas alone.

// A reusable section fragment expanded into a template via `{ type: "partial", ref }` before
// validation/compilation. `sections` are kept loose (`z.unknown()`) here — they are validated as real
// sections once inlined. Kept in its own module so the root descriptor schema stays under max-lines.

/** A partial variable: text, or a typed value (core/partial-variables.ts); null means "absent". */
export const PartialValueSchema: z.ZodType<PartialValue> = z.lazy(() =>
  z.union([
    z.string(),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(PartialValueSchema),
    z.record(z.string(), PartialValueSchema),
  ])
);

/** The rhetorical job a partial does in a video — what an agent picks it for. */
export const PARTIAL_JOBS = [
  'hook',
  'orient',
  'reveal',
  'emphasize',
  'prove',
  'compare',
  'bridge',
  'ask',
  'brand',
  'close',
] as const;

export const PARTIAL_JOB_DESCRIPTIONS: Record<(typeof PARTIAL_JOBS)[number], string> = {
  hook: 'stop the scroll in the first seconds',
  orient: 'tell the viewer where they are (title, chapter, speaker)',
  reveal: 'uncover a product, answer or result',
  emphasize: 'punch one word, number or claim',
  prove: 'back a claim with a stat, quote or demo',
  compare: 'set two options side by side (this or that, before/after)',
  bridge: 'carry the viewer from one idea to the next',
  ask: 'pose a question or call to action',
  brand: 'sign the video with the logo or identity',
  close: 'land the ending and release the viewer',
};

export const PartialEnvelopeSchema = z
  .object({
    in: z.number().min(0).max(600),
    out: z.number().min(0).max(600),
  })
  .strict();

export const SyncPointSchema = z
  .object({
    // clone(): a schema of its own, so the prose schema-docs.ts attaches stays off the shared one.
    id: TimeNameSchema.clone(),
    offset: z.number().min(0).max(600),
  })
  .strict();

export const TemplatePartialSchema = z
  .object({
    id: z.string(),
    description: z.string().optional(),
    variables: z.record(z.string(), PartialValueSchema).optional(),
    variants: z.record(z.string(), z.record(z.string(), PartialValueSchema)).optional(),
    escape: z.boolean().optional(),
    sections: z.array(z.unknown()),
    envelope: PartialEnvelopeSchema.optional(),
    syncPoints: z.array(SyncPointSchema).max(16).optional(),
    jobs: z.array(z.enum(PARTIAL_JOBS)).max(4).optional(),
    useWhen: z.string().max(400).optional(),
    avoidWhen: z.string().max(400).optional(),
  })
  .superRefine((partial, ctx) => {
    const limit = partial.envelope?.in;

    for (const [index, point] of (partial.syncPoints ?? []).entries()) {
      if (limit !== undefined && point.offset > limit + 1e-9) {
        ctx.addIssue({
          code: 'custom',
          path: ['syncPoints', index, 'offset'],
          message: `sync point "${point.id}" at ${point.offset}s is after the IN envelope (${limit}s)`,
        });
      }
    }
  });

export const PartialAlignSchema = z
  .object({
    sync: TimeNameSchema.clone(),
    to: z.union([z.number().min(0), TimeRefSchema]),
  })
  .strict();

// Fields of the `{ type: "partial", ref }` section (spread into PartialSectionSchema).
export const PARTIAL_REF_VARIABLE_FIELDS = {
  variables: z.record(z.string(), PartialValueSchema).optional(),
  variant: z.string().optional(),
};

export const PARTIAL_REF_TIMING_FIELDS = {
  duration: z.number().positive().max(3600).optional(),
  align: PartialAlignSchema.optional(),
};

export const PartialRefTimingSchema = z.object(PARTIAL_REF_TIMING_FIELDS);

export type PartialEnvelope = z.infer<typeof PartialEnvelopeSchema>;
export type SyncPoint = z.infer<typeof SyncPointSchema>;
export type PartialAlign = z.infer<typeof PartialAlignSchema>;
export type PartialJob = (typeof PARTIAL_JOBS)[number];
