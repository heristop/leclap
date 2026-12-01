import { supportedResolutions, type ResolutionPlatform } from '@/core/resolution';
import { aspectIssues } from './aspect-issues';
import type { ValidationError } from './types';

/**
 * `global.resolution: "4k"` parses (the schema names it everywhere) but only Node renders it: elsewhere a
 * validation error rather than a render that silently falls back to another size.
 */
export function resolutionIssues(descriptor: unknown, platform?: ResolutionPlatform): ValidationError[] {
  return [
    ...unsupportedResolution(descriptor, platform),

    ...aspectIssues(descriptor),
  ];
}

function unsupportedResolution(descriptor: unknown, platform?: ResolutionPlatform): ValidationError[] {
  const global = (descriptor as { global?: { resolution?: unknown } } | null)?.global;
  const resolution = global?.resolution;

  if (typeof resolution !== 'string' || supportedResolutions(platform).includes(resolution as never)) return [];

  if (resolution !== '4k') return [];

  return [
    {
      path: 'global.resolution',
      message: 'global.resolution "4k" is not available on this platform.',
      code: 'resolution_unsupported',
      hint: '4k renders on Node (CLI, MCP); here use "1080p" (or "720p").',
      suggestion: '1080p',
      kind: 'judgement',
    },
  ];
}
