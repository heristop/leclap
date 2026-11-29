import { describe, expect, it } from 'vitest';
import { applyComparisonDurations, placeProbedAnchors } from '@/core/layout/comparison-timeline';
import { recordComparisonSources } from '@/director/render-needs';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import type { ProjectBuildInfos } from '@/core/types';

// Anchors and the off-frame check are laid out on the frame the render draws (the platform's orientation when the
// template names none) and, for `orientation: auto`, on the captures the director probes.

type Input = { width: number; options: Record<string, unknown> };

const title = {
  name: 'title',
  type: 'html',
  html: '<p>x</p>',
  width: 10,
  height: 40,
  options: { anchor: { pane: 0, edge: 'above' } },
};

function comparison(layout: Record<string, unknown> = {}) {
  return {
    name: 'cmp',
    type: 'color_background',
    options: { backgroundColor: '#000000' },
    inputs: [title],
    layout: { type: 'comparison', duration: 4, panes: [{ source: 'a.mp4' }, { source: 'b.mp4' }], ...layout },
  };
}

function placed(global: Record<string, unknown>, layout: Record<string, unknown> = {}) {
  const out = applyComparisonDurations({ global, sections: [comparison(layout)] }, 30);

  return { input: (out.descriptor.sections[0] as { inputs: Input[] }).inputs[0], findings: out.findings };
}

describe('comparison anchors on the rendered frame', () => {
  it('lays a platform-only template out on the platform frame', () => {
    expect(placed({ platform: 'tiktok' }).input).toEqual(placed({ orientation: 'portrait' }).input);
  });

  it('reports panes past a platform frame', () => {
    const codes = placed({ platform: 'tiktok' }, { geometry: { top: 700 } }).findings;

    expect(codes.map((found) => found.code)).toContain('comparison_pane_off_frame');
  });

  it('keeps the anchor of an auto layout without authored sizes until the captures are probed', () => {
    const { input } = placed({ orientation: 'landscape' });

    expect(input.options.anchor).toEqual(title.options.anchor);
  });

  it('places the anchor again on the probed captures, then drops it', () => {
    const portrait = placed({ orientation: 'landscape' }, { orientation: 'portrait' }).input;
    const sections = [
      applyComparisonDurations({ global: { orientation: 'landscape' }, sections: [comparison()] }, 30),
    ].map((out) => out.descriptor.sections[0]);
    const sizes = {
      cmp: [
        { w: 390, h: 844, duration: 4 },
        { w: 390, h: 844, duration: 4 },
      ],
    };

    placeProbedAnchors(sections, sizes, { w: 1280, h: 720 });

    const input = (sections[0] as { inputs: Input[] }).inputs[0];

    expect(input).toEqual(portrait);
    expect(input.options).not.toHaveProperty('anchor');
  });

  it('moves the anchored layers to the probed panes when the director reads the captures', async () => {
    const portrait = placed({ orientation: 'landscape' }, { orientation: 'portrait' }).input;
    const bound = comparison({ panes: [{ source: 'before' }, { source: 'after' }] });
    const descriptor = applyComparisonDurations(
      { global: { orientation: 'landscape' }, sections: [bound] },
      30
    ).descriptor;
    const ffmpeg = {
      probeUnavailableReason: null,
      getInfos: async () => ({ width: 390, height: 844, duration: 10 }),
    } as unknown as AbstractFFmpeg;
    const buildInfos = {} as ProjectBuildInfos;

    await recordComparisonSources(descriptor.sections, buildInfos, {
      ffmpeg,
      descriptor,
      userVideoPaths: { before: '/captures/before.webm', after: '/captures/after.webm' },
      isFile: async () => true,
    });

    expect((descriptor.sections[0] as { inputs: Input[] }).inputs[0]).toEqual(portrait);
  });
});
