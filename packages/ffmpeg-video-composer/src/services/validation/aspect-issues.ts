import { parseAspect } from '@/core/aspect';
import type { ValidationError } from './types';

/** `global.aspect` must be an integer "W:H" within 1:4 to 4:1: `aspect_invalid` or `aspect_out_of_range`. */
export function aspectIssues(descriptor: unknown): ValidationError[] {
  const aspect = (descriptor as { global?: { aspect?: unknown } } | null)?.global?.aspect;

  if (aspect === undefined) return [];

  const parsed = parseAspect(aspect);

  if ('ratio' in parsed) return [];

  return [
    {
      path: 'global.aspect',
      message: parsed.message,
      code: parsed.code,
      hint:
        parsed.code === 'aspect_invalid'
          ? 'Write two positive integers: "global.aspect": "5:4".'
          : 'Keep the ratio between 1:4 and 4:1, or use a named format in global.orientation.',
      kind: 'judgement',
    },
  ];
}
