// Packaged samples for load_sample: the samples module (~300 KB) is imported on first use only, and a
// sample opens in the builder when it is native, holds no effect sections, has a resolution the browser renders
// (so not 4k) and is a showcase sample (a template packaged only to be rendered from a content file, `leclap
// render evidence`, has no showcase page and nothing the builder can fill) (list_samples `openable`).
import { sampleSupported } from 'ffmpeg-video-composer/src/samples.ts';
import type { SampleDetail } from 'ffmpeg-video-composer/src/samples/types.ts';
import { fail } from './results';
import type { ToolResult } from './types';

/** The sample `id`, or null when there is none. */
export async function loadSample(id: string): Promise<SampleDetail | null> {
  const { getSample } = await import('ffmpeg-video-composer/src/samples.ts');

  try {
    return getSample(id);
  } catch {
    return null;
  }
}

type Openable = Pick<SampleDetail, 'backend' | 'requirements' | 'resolution' | 'showcasePath'>;

/** Whether the builder can hold a sample (summary or detail): native, no effects, a resolution the browser renders. */
export function openable(sample: Openable): boolean {
  return (
    sample.backend === 'native' &&
    sample.requirements.effects.length === 0 &&
    sampleSupported(sample, 'browser') &&
    sample.showcasePath !== undefined
  );
}

// What keeps the builder from holding a sample `openable` refuses.
function refusalReason(id: string, sample: Openable): string {
  if (sample.backend !== 'native') {
    return `${id} renders on another backend (${sample.backend}) the builder cannot hold.`;
  }

  if (sample.requirements.effects.length > 0) return `${id} uses registered effects the builder cannot hold.`;

  if (!sampleSupported(sample, 'browser')) return `${id} renders at a resolution the browser cannot render.`;

  return `${id} is packaged only to be rendered from a content file: the builder has nothing to fill.`;
}

/** Why `id` cannot be opened in the builder, or null when it can. */
export async function sampleCheck(id: string): Promise<ToolResult | null> {
  const sample = await loadSample(id);

  if (!sample) return fail('not_found', `No sample ${id}.`, { hint: 'Use list_samples to discover ids.' });

  if (!openable(sample)) {
    return fail('builder_unsupported_section', refusalReason(id, sample), {
      hint: 'Pick a sample with openable: true.',
    });
  }

  return null;
}
