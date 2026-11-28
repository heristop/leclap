import { SUPPORTED_RESOLUTIONS } from '@/core/resolution';
import type { ValidationError } from './types';

/**
 * `global.resolution: "4k"` parses (the schema names it) but no platform renders it yet: a validation error
 * rather than a render that silently falls back to another size.
 */
export function resolutionIssues(descriptor: unknown): ValidationError[] {
  const global = (descriptor as { global?: { resolution?: unknown } } | null)?.global;
  const resolution = global?.resolution;

  if (typeof resolution !== 'string' || SUPPORTED_RESOLUTIONS.includes(resolution as never)) return [];

  if (resolution !== '4k') return [];

  return [
    {
      path: 'global.resolution',
      message: 'global.resolution "4k" is not available yet.',
      code: 'resolution_unsupported',
      hint: 'Use "1080p" (or "720p") until 4k is enabled per platform.',
      suggestion: '1080p',
      kind: 'judgement',
    },
  ];
}
