import { z } from 'zod';
import { EVIDENCE_MUSIC_TRACKS, unknownTrackMessage } from './evidence-music-tracks';

// The `evidence.music` group: an optional quiet music bed under the whole video, played through the template's
// `global.music`. Spread into the group of schemas/evidence.schemas.ts.

const MUSIC_OBJECT = z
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
    track: z
      .string()
      .min(1)
      .max(64)
      .refine((id) => EVIDENCE_MUSIC_TRACKS.includes(id), {
        error: (issue) => unknownTrackMessage(String(issue.input)),
      })
      .describe(
        'A track of the bundled music library, by id (afterword-zen-lofi, lofi-chill, cafe-jazz, ...), in place of src: ' +
          'it needs no file of yours. Name src or track, not both.'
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
  .refine((music) => music.src === undefined || music.track === undefined, {
    message: 'name src or track, not both: src is a file of yours, track one of the library',
  })
  .describe(
    'An optional quiet music bed under the whole video; none without src or track. It fades in over the first transition ' +
      'duration and out over the last; between sections the per-section legs crossfade, which can dip the level a ' +
      'little at each boundary.'
  );

export const MUSIC_GROUP = z
  .union([MUSIC_OBJECT, z.boolean()])
  .describe(
    'true: the default library track (afterword-zen-lofi) at the default volume; false: no music; an object: a bed ' +
      'from src (a file) or track (a library id).'
  );
