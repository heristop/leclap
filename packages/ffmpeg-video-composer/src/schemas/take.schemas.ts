import { z } from 'zod';
import { timeValue } from './time.schemas';
import { LANGUAGE_TAG, TRANSCRIBE_MODELS } from './transcribe.schemas';

// Take editing on video / project_video sections: silence trimming, explicit keep windows and B-roll
// cutaways. Split from footage.schemas.ts for its line budget; its FOOTAGE_OPTION_FIELDS spreads these in.

// The prose of this schema lives in take.docs.ts, attached by describeSchemaDocs() (schema-docs.ts).
export const TrimSilenceSchema = z
  .object({
    edges: z.boolean().optional(),
    gaps: z
      .object({
        minSilence: z.number().min(0.1).max(10).optional(),
        margin: z.number().min(0).max(2).optional(),
        threshold: z.number().min(-90).max(-10).optional(),
      })
      .strict()
      .optional(),
    crossfade: z.boolean().optional(),
    dissolve: z.boolean().optional(),
    fillers: z
      .object({
        language: z
          .string()
          .min(2)
          .max(35)
          .regex(LANGUAGE_TAG, 'a BCP-47 language tag such as "fr" or "en-US"')
          .optional(),
        model: z.enum(TRANSCRIBE_MODELS).optional(),
        words: z.array(z.string().min(1).max(40)).max(20).optional(),
        margin: z.number().min(0).max(0.2).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .or(z.literal(true));

export const KeepRangeSchema = z
  .tuple([
    z.number().min(0).describe('Window start, seconds into the source clip.'),
    z.number().positive().describe('Window end, seconds into the source clip (after the start).'),
  ])
  .describe('One kept window [from, to] of the source clip, in source seconds.');

export const KeepRangesSchema = z
  .array(KeepRangeSchema)
  .min(1)
  .max(200)
  .describe(
    'Source windows to keep, ascending and non-overlapping, e.g. [[0.4, 3.2], [4.1, 9.8]]: the clip is cut to ' +
      'these pieces back to back (trim/atrim + concat, every backend). The explicit form of trimSilence.'
  );

export const CutawaySchema = z
  .object({
    url: z.string().min(1).describe('URL or assets-relative path of the B-roll clip.'),
    at: timeValue(z.number().min(0)).describe(
      'When the cutaway starts, in section seconds (after any trimming) or a time reference ("50%", "cue:demo").'
    ),
    duration: z.number().positive().describe('How long the cutaway covers the main footage, in seconds.'),
    from: z.number().min(0).optional().describe('Seconds into the B-roll clip to start from (default 0).'),
    audio: z
      .enum(['a', 'b', 'mix'])
      .optional()
      .describe(
        'Sound during the cutaway: a = keep the main audio (default, e.g. voice-over on B-roll), b = switch to the ' +
          "cutaway's own audio, mix = both. b/mix need a cutaway clip with an audio track."
      ),
    fit: z
      .enum(['cover', 'contain'])
      .optional()
      .describe('Frame the B-roll: cover = fill and crop (default), contain = whole clip with bars.'),
  })
  .strict()
  .describe('A B-roll clip shown over the main footage for a window while the main timeline keeps running.');

export const CutawaysSchema = z
  .array(CutawaySchema)
  .max(32)
  .describe(
    'B-roll cutaways over this section, ascending by `at` and non-overlapping. The main clip keeps playing ' +
      'underneath (its audio too, unless audio is b).'
  );
