import { z } from 'zod';

import type { RenderResult } from './renderRunner.js';

type Rendered = Extract<RenderResult, { ok: true }>;

export const posterArg = z
  .union([z.boolean(), z.number().min(0)])
  .optional()
  .describe(
    'Also write a WebP still of the video next to it (posterPath). true = the default moment (global.poster.at, ' +
      'else the middle of the first comparison hold, else one second into the first walkthrough step, else the ' +
      'middle); a number = that many seconds into the video (past the end is clamped, with a warning). The video ' +
      'is the deliverable: a poster that cannot be written (an FFmpeg without libwebp) is a posterWarnings entry, ' +
      'never a failure.'
  );

export const posterOutputShape = {
  posterPath: z.string().optional(),
  posterAt: z.number().optional(),
  posterWarnings: z.array(z.string()).optional(),
};

// compose_video `poster`: false or absent writes none, true the engine's default moment, a number that second
// (0 is a real moment, so it is never read as "off").
export function posterRequest(poster: boolean | number | undefined): { poster?: { at?: number } } {
  if (poster === undefined || poster === false) return {};

  return { poster: poster === true ? {} : { at: poster } };
}

// The poster fields of the structured result: only what the render produced.
export function posterFields(result: Pick<Rendered, 'posterPath' | 'posterAt' | 'posterWarnings'>) {
  return {
    ...(result.posterPath ? { posterPath: result.posterPath } : {}),
    ...(result.posterAt === undefined ? {} : { posterAt: result.posterAt }),
    ...(result.posterWarnings ? { posterWarnings: result.posterWarnings } : {}),
  };
}

// The poster's path, or why there is none: the agent reads it in the render's own line.
export function posterSummary(result: Rendered): string {
  const warnings = result.posterWarnings?.length ? ` (${result.posterWarnings.join('; ')})` : '';

  if (result.posterPath) return ` Poster ${result.posterPath}${warnings}.`;

  return warnings ? ` No poster${warnings}.` : '';
}
