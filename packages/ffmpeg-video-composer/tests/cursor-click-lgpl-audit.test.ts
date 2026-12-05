import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { sfxGraph } from '@/editor/utils/sfx-mix';
import { planSfx } from '@/editor/utils/sfx-plan';
import type { Section } from '@/core/types';
import { parseEnabledFilters } from '../scripts/capability-sources';

// #262: the click of a cursor press is one synthesized sample, delayed to each press by the mix every sound effect
// goes through; it adds no filter to what the device build must carry (see lgpl-filter-audit.test.ts for the rest).

const here = path.dirname(fileURLToPath(import.meta.url));
const enabled = parseEnabledFilters(fs.readFileSync(path.resolve(here, '../../../scripts/ffmpeg/common.sh'), 'utf8'));

describe('LGPL device filter audit: the click of a cursor press', () => {
  it('is one sample split per press, through filters the device build has', () => {
    const sections = [{ name: 'walk', type: 'color_background', options: { duration: 6 } }] as unknown as Section[];
    const cue = (at: number) => ({ at, volume: 0.063 });
    const placements = planSfx(
      sections,
      { durations: { walk: 6 }, transitions: [], clicks: { walk: { wlk_: [cue(1), cue(2), cue(3.5)] } } },
      undefined
    );
    const { graph } = sfxGraph({
      placements,
      firstInput: 1,
      channelConfig: 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo',
      sampleRate: 48000,
      deviceFilters: DEVICE_FILTERS,
    });
    const names = new Set([...graph.matchAll(/(?:^|[\],;]\s*)([a-z0-9_]+)=/g)].map((match) => match[1]));

    expect(placements).toHaveLength(3);
    expect(graph.match(/asplit=3/g)).toHaveLength(1);
    expect([...names].sort()).toEqual(['adelay', 'aformat', 'asplit', 'volume']);

    for (const name of [...names, 'amix']) expect(enabled.has(name), `the click mix needs "${name}"`).toBe(true);
  });
});
