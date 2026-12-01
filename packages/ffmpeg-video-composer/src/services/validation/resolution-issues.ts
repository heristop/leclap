import { aspectOrientation } from '@/core/aspect';
import { frameFitsOpenH264, OPENH264_MAX_FRAME_PIXELS } from '@/core/encoding';
import {
  currentResolutionPlatform,
  resolutionScale,
  supportedResolutions,
  type ResolutionPlatform,
} from '@/core/resolution';
import { aspectIssues } from './aspect-issues';
import type { ValidationError } from './types';

/**
 * `global.resolution: "4k"` parses (the schema names it everywhere) but only Node renders it: elsewhere a
 * validation error rather than a render that silently falls back to another size.
 */
export function resolutionIssues(descriptor: unknown, platform?: ResolutionPlatform): ValidationError[] {
  return [
    ...unsupportedResolution(descriptor, platform),
    ...oversizedFrame(descriptor, platform),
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

/**
 * On device (libopenh264) a 4k frame past OpenH264's pixel limit would fail at encoder init: a wide format
 * (cinema 21:9, a 4:1 aspect) is refused here, with the frame size, rather than failing mid-render.
 */
function oversizedFrame(descriptor: unknown, platform?: ResolutionPlatform): ValidationError[] {
  const global = (descriptor as { global?: { resolution?: unknown; orientation?: string; aspect?: unknown } } | null)
    ?.global;

  if (global?.resolution !== '4k' || (platform ?? currentResolutionPlatform()) !== 'device') return [];

  if (!supportedResolutions(platform).includes('4k')) return [];

  const orientation =
    (global.aspect === undefined ? undefined : aspectOrientation(global.aspect)) ?? global.orientation;
  const scale = resolutionScale(orientation, '4k');

  if (frameFitsOpenH264(scale)) return [];

  return [
    {
      path: 'global.resolution',
      message: `global.resolution "4k" makes a ${scale.replace(':', 'x')} frame, over the ${OPENH264_MAX_FRAME_PIXELS} pixels the on-device encoder accepts.`,
      code: 'resolution_frame_too_large',
      hint: 'Use "1080p" for this format, or a less wide aspect at 4k.',
      suggestion: '1080p',
      kind: 'judgement',
    },
  ];
}
