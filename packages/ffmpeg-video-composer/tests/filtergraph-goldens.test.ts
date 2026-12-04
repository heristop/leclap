import { describe, expect, it } from 'vitest';
import { compiledGraph, PROFILES, TEMPLATE_IDS, withDryRunFFmpeg } from './fixtures/golden-graph';

// Filtergraph goldens (docs/plans/motion-system.md §1): the exact, normalized FFmpeg command set each
// bundled template compiles to, per platform profile. Platform-independent (no FFmpeg runs, see
// DryRunFFmpeg), so any change to what a template renders shows up here as a reviewable diff. After an
// intended change, refresh with `pnpm --filter ffmpeg-video-composer exec vp test run
// tests/filtergraph-goldens.test.ts -u` and review the golden diff like code.
//
// Music is disabled: the Node music adapter spawns FFmpeg itself to loop the track, outside the adapter
// seam this suite replaces.

withDryRunFFmpeg('filtergraph-goldens');

describe('filtergraph goldens', () => {
  for (const id of TEMPLATE_IDS) {
    for (const profile of Object.keys(PROFILES) as Array<keyof typeof PROFILES>) {
      it(`${id} (${profile})`, async () => {
        await expect(await compiledGraph(id, profile)).toMatchFileSnapshot(`__goldens__/${profile}/${id}.txt`);
      }, 60000);
    }
  }
});
