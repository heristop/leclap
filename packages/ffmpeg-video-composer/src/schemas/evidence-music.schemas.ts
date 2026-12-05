import { z } from 'zod';

// The `evidence.music` group: an optional quiet music bed under the whole video, played through the template's
// `global.music`. Spread into the group of schemas/evidence.schemas.ts.

export const MUSIC_GROUP = z
  .object({
    src: z
      .string()
      .min(1)
      .max(1024)
      .describe(
        'The bed: an audio file inside the project (relative to the content file, or to the project root in ' +
          'leclap.config.json), a regular file of at most 64 MB; a URL or a path outside it is refused. It plays ' +
          'under the whole video and is cut to its length; a logo beat keeps the music slot.'
      ),
    volume: z
      .number()
      .min(0)
      .max(1)
      .describe(
        "Multiplies the track's own level in the mix, 0 to 1 (default 0.12, -18 dB: quiet under the clicks; a " +
          'track mastered near -14 LUFS plays near -32).'
      ),
  })
  .partial()
  .strict()
  .describe(
    'An optional quiet music bed under the whole video; none without src. It fades in over the first transition ' +
      'duration and out over the last; between sections the per-section legs crossfade, which can dip the level a ' +
      'little at each boundary.'
  );
