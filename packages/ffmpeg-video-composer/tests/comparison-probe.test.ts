import { describe, expect, it } from 'vitest';
import type { FFMpegInfos, ProjectBuildInfos, Section } from '@/core/types';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { probeComparisonSources } from '@/director/comparison-probe';
import { recordBuildComparisonSources } from '@/director/render-needs';

type Probe = { w: number; h: number; duration: number | null };

function infos({ w, h, duration }: Probe, extra: Partial<FFMpegInfos> = {}): FFMpegInfos {
  return {
    duration,
    videoCodec: 'vp9',
    audioCodec: null,
    sampleRate: null,
    width: w,
    height: h,
    ...extra,
  } as FFMpegInfos;
}

function section(layout: Record<string, unknown> = {}, name = 'cmp'): Section {
  return {
    name,
    type: 'color_background',
    options: { duration: 4 },
    layout: {
      type: 'comparison',
      duration: 4,
      panes: [{ source: 'before-desktop', trim: { from: 1.7 } }, { source: 'after-desktop' }],
      ...layout,
    },
  } as unknown as Section;
}

function deps(table: Record<string, Probe | Error>, overrides: Record<string, unknown> = {}) {
  return {
    ffmpeg: { probeUnavailableReason: null } as unknown as AbstractFFmpeg,
    userVideoPaths: { 'before-desktop': '/w/before.webm', 'after-desktop': '/w/after.webm' },
    sourceInfos: async (url: string): Promise<FFMpegInfos> => {
      const entry = table[url] as Probe | Error | undefined;

      if (!entry) throw new Error(`no probe for ${url}`);

      if (entry instanceof Error) throw entry;

      return infos(entry);
    },
    ...overrides,
  };
}

const DESKTOP = { w: 1280, h: 800, duration: 8 };

async function failure(promise: Promise<unknown>): Promise<Error & { code?: string }> {
  try {
    await promise;
  } catch (error) {
    return error as Error & { code?: string };
  }

  throw new Error('expected the probe to reject');
}

describe('probeComparisonSources', () => {
  it('records size and duration for both panes', async () => {
    const result = await probeComparisonSources(
      [section()],
      deps({ '/w/before.webm': DESKTOP, '/w/after.webm': { w: 1280, h: 800, duration: 6 } })
    );

    expect(result.cmp).toEqual([
      { w: 1280, h: 800, duration: 8 },
      { w: 1280, h: 800, duration: 6 },
    ]);
  });

  it('refuses a capture shorter than trim + duration with the missing seconds', async () => {
    const error = await failure(
      probeComparisonSources(
        [section()],
        deps({ '/w/before.webm': { w: 1280, h: 800, duration: 3.2 }, '/w/after.webm': DESKTOP })
      )
    );

    expect(error.code).toBe('comparison_source_too_short');
    expect(error.message).toMatch(/2\.50s short/);
    expect(error.message).toContain('the capture holds 3.20s but trim 1.7s + duration 4s needs 5.70s');
  });

  it('refuses captures of different orientation, naming both sizes', async () => {
    const error = await failure(
      probeComparisonSources(
        [section()],
        deps({ '/w/before.webm': DESKTOP, '/w/after.webm': { w: 393, h: 851, duration: 8 } })
      )
    );

    expect(error.code).toBe('comparison_source_mismatch');
    expect(error.message).toContain('before is 1280x800, after is 393x851');
  });

  it('refuses a same-aspect capture at another scale, saying why', async () => {
    const error = await failure(
      probeComparisonSources(
        [section()],
        deps({ '/w/before.webm': DESKTOP, '/w/after.webm': { w: 2560, h: 1600, duration: 8 } })
      )
    );

    expect(error.code).toBe('comparison_source_mismatch');
    expect(error.message).toContain('same pixel size because focus/spotlight rects are in capture pixels');
    expect(error.message).toContain('1280x800');
    expect(error.message).toContain('2560x1600');
  });

  it('refuses captures of the same orientation but another size', async () => {
    const error = await failure(
      probeComparisonSources(
        [section()],
        deps({ '/w/before.webm': DESKTOP, '/w/after.webm': { w: 1024, h: 768, duration: 8 } })
      )
    );

    expect(error.code).toBe('comparison_source_mismatch');
  });

  it('accepts sizes that differ by codec even-rounding', async () => {
    const result = await probeComparisonSources(
      [section()],
      deps({
        '/w/before.webm': { w: 393, h: 851, duration: 8 },
        '/w/after.webm': { w: 392, h: 850, duration: 8 },
      })
    );

    expect(result.cmp.map((entry) => entry?.w)).toEqual([393, 392]);
  });

  it('swaps the size of a capture the display rotates', async () => {
    const error = await failure(
      probeComparisonSources([section()], {
        ...deps({}),
        sourceInfos: async (url: string) =>
          infos(
            { w: 1920, h: 1080, duration: 8 },
            url.includes('before') ? { traits: { rotation: 90 } as FFMpegInfos['traits'] } : {}
          ),
      })
    );

    expect(error.message).toContain('before is 1080x1920, after is 1920x1080');
  });

  it('refuses a focus rect outside the capture', async () => {
    const error = await failure(
      probeComparisonSources(
        [section({ focus: { rect: [1200, 700, 200, 200] } })],
        deps({ '/w/before.webm': DESKTOP, '/w/after.webm': DESKTOP })
      )
    );

    expect(error.code).toBe('comparison_rect_outside_source');
    expect(error.message).toContain('1280x800');
  });

  it('does not check a canvas-space rect against the capture', async () => {
    const result = await probeComparisonSources(
      [section({ spotlight: { rect: [1200, 700, 200, 200], space: 'canvas' } })],
      deps({ '/w/before.webm': DESKTOP, '/w/after.webm': DESKTOP })
    );

    expect(result.cmp).toHaveLength(2);
  });

  it('resolves a pane source named by a --video binding', async () => {
    const result = await probeComparisonSources(
      [section({ panes: [{ source: 'before-desktop', trim: { from: 1 } }, { source: 'after-desktop' }] })],
      deps(
        { '/w/raw/before.webm': DESKTOP, '/w/raw/after.webm': DESKTOP },
        { userVideoPaths: { 'before-desktop': '/w/raw/before.webm', 'after-desktop': '/w/raw/after.webm' } }
      )
    );

    expect(result.cmp[0]).toEqual(DESKTOP);
  });

  it('returns null sizes when the adapter cannot probe', async () => {
    const result = await probeComparisonSources(
      [section()],
      deps({}, { ffmpeg: { probeUnavailableReason: 'no ffprobe' } as unknown as AbstractFFmpeg })
    );

    expect(result.cmp).toEqual([null, null]);
  });

  it('returns null for a capture that fails to probe, and skips the duration check', async () => {
    const result = await probeComparisonSources(
      [section()],
      deps({ '/w/before.webm': new Error('boom'), '/w/after.webm': { w: 1280, h: 800, duration: null } })
    );

    expect(result.cmp[0]).toBeNull();
    expect(result.cmp[1]).toEqual({ w: 1280, h: 800, duration: null });
  });

  it('ignores sections without a comparison layout', async () => {
    const result = await probeComparisonSources([{ name: 'x', type: 'color_background' } as Section], deps({}));

    expect(result).toEqual({});
  });

  it.each([
    'concat:/etc/passwd|x',
    'http://127.0.0.1/x.mp4',
    'subfile,,start,0,,end,1,,:/etc/passwd',
    '-i',
    '/w/ok.webm',
  ])('never hands a pane source written in the template (%s) to ffprobe', async (source) => {
    const probed: string[] = [];
    const result = await probeComparisonSources([section({ panes: [{ source }, { source }] })], {
      ...deps({}),
      userVideoPaths: {},
      sourceInfos: async (url: string) => {
        probed.push(url);

        return infos(DESKTOP);
      },
    });

    expect(probed).toEqual([]);
    expect(result.cmp).toEqual([null, null]);
  });

  it.each(['concat:/etc/passwd|x', 'http://127.0.0.1/x.mp4', '-evil.webm'])(
    'does not probe a binding that points at %s',
    async (target) => {
      const probed: string[] = [];
      const result = await probeComparisonSources([section()], {
        ...deps({}),
        userVideoPaths: { 'before-desktop': target, 'after-desktop': target },
        sourceInfos: async (url: string) => {
          probed.push(url);

          return infos(DESKTOP);
        },
      });

      expect(probed).toEqual([]);
      expect(result.cmp).toEqual([null, null]);
    }
  );

  it('does not probe a binding that is not an existing file', async () => {
    const probed: string[] = [];
    const result = await probeComparisonSources([section()], {
      ...deps({}),
      isFile: async () => false,
      sourceInfos: async (url: string) => {
        probed.push(url);

        return infos(DESKTOP);
      },
    });

    expect(probed).toEqual([]);
    expect(result.cmp).toEqual([null, null]);
  });

  it('accepts a Windows drive path as a binding', async () => {
    const result = await probeComparisonSources([section()], {
      ...deps({ [String.raw`C:\v\a.webm`]: DESKTOP }),
      userVideoPaths: { 'before-desktop': String.raw`C:\v\a.webm`, 'after-desktop': String.raw`C:\v\a.webm` },
    });

    expect(result.cmp[0]).toEqual(DESKTOP);
  });

  it("a walkthrough layout's binding is probed into one size", async () => {
    const walkthrough = (source: string, name: string) =>
      ({
        name,
        type: 'color_background',
        options: { duration: 6 },
        layout: { type: 'walkthrough', source, trim: { from: 1 } },
      }) as unknown as Section;
    const probed: string[] = [];
    const result = await probeComparisonSources(
      [walkthrough('before-desktop', 'wlk'), walkthrough('captures/raw.webm', 'raw')],
      {
        ...deps({ '/w/before.webm': DESKTOP }),
        sourceInfos: async (url: string) => {
          probed.push(url);

          return infos(DESKTOP);
        },
      }
    );

    expect(result.wlk).toEqual([DESKTOP]);
    // A path written in the template is never probed: only a --video binding is.
    expect(result.raw).toEqual([null]);
    expect(probed).toEqual(['/w/before.webm']);
  });

  it("a project_video walkthrough naming itself probes the section's own binding", async () => {
    const section = {
      name: 'before-desktop',
      type: 'project_video',
      options: { duration: 3 },
      layout: { type: 'walkthrough', source: 'before-desktop' },
    } as unknown as Section;
    const result = await probeComparisonSources([section], deps({ '/w/before.webm': DESKTOP }));

    expect(result['before-desktop']).toEqual([DESKTOP]);
  });

  it('a walkthrough step rect outside the capture stops', async () => {
    const steps = [
      { at: 0.5, rect: { x: 40, y: 40, w: 200, h: 100 } },
      { at: 2 },
      { at: 4, rect: { x: 1200, y: 700, w: 200, h: 200 } },
    ];
    const walk = {
      name: 'wlk',
      type: 'color_background',
      options: { duration: 6 },
      layout: { type: 'walkthrough', source: 'before-desktop', focus: { style: 'highlight', steps } },
    } as unknown as Section;
    const error = await failure(probeComparisonSources([walk], deps({ '/w/before.webm': DESKTOP })));

    expect(error.message).toMatch(/walkthrough_rect_outside_source/);
    expect(error.message).toContain('focus.steps[2].rect');
    expect(error.message).toContain('1280x800');
  });

  it('warns, without stopping, when a walkthrough capture is shorter than its clip', async () => {
    const walk = (duration: number) =>
      ({
        name: 'wlk',
        type: 'color_background',
        options: { duration },
        layout: { type: 'walkthrough', source: 'before-desktop', trim: { from: 1 } },
      }) as unknown as Section;
    const warnings: string[] = [];
    const probe = (length: number, clip: number) =>
      probeComparisonSources([walk(clip)], {
        ...deps({ '/w/before.webm': { ...DESKTOP, duration: length } }),
        warn: (message: string) => warnings.push(message),
      });

    expect((await probe(5, 6)).wlk).toEqual([{ ...DESKTOP, duration: 5 }]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(/walkthrough_source_too_short/);
    expect(warnings[0]).toContain('5.00s');
    expect(warnings[0]).toContain('7.00s');

    await probe(7, 6);
    await probe(8, 6);
    expect(warnings).toHaveLength(1);
  });

  it('reads a section duration given as text, as the CLI does', async () => {
    const warnings: string[] = [];
    const walk = {
      name: 'wlk',
      type: 'color_background',
      options: { duration: '6' },
      layout: { type: 'walkthrough', source: 'before-desktop' },
    } as unknown as Section;

    await probeComparisonSources([walk], {
      ...deps({ '/w/before.webm': { ...DESKTOP, duration: 5 } }),
      warn: (message: string) => warnings.push(message),
    });

    expect(warnings).toEqual([expect.stringMatching(/walkthrough_source_too_short/)]);
  });

  it('leaves the short-capture warning to a host that measured that capture, and only that one', async () => {
    const walk = {
      name: 'wlk',
      type: 'color_background',
      options: { duration: 6 },
      layout: { type: 'walkthrough', source: 'before-desktop' },
    };
    const record = async (hostCheckedCaptureLengths?: string[]) => {
      const warnings: string[] = [];

      await recordBuildComparisonSources({ sections: [walk] }, {} as ProjectBuildInfos, {
        config: {
          userVideoPaths: { 'before-desktop': '/w/before.webm' },
          ...(hostCheckedCaptureLengths && { hostCheckedCaptureLengths }),
        },
        ffmpegAdapter: {
          probeUnavailableReason: null,
          getInfos: async () => infos({ ...DESKTOP, duration: 5 }),
        } as unknown as AbstractFFmpeg,
        filesystemAdapter: { stat: async () => true },
        logger: { warn: (message: string) => warnings.push(message) },
      });

      return warnings;
    };

    expect(await record()).toHaveLength(1);
    expect(await record(['/w/before.webm'])).toEqual([]);
    // A capture the host could not probe, or whose clip it could not read, is still the engine's to report.
    expect(await record(['/w/after.webm'])).toHaveLength(1);
  });

  it('records null for a walkthrough when the adapter cannot probe', async () => {
    const result = await probeComparisonSources(
      [
        {
          name: 'wlk',
          type: 'color_background',
          layout: { type: 'walkthrough', source: 'before-desktop' },
        } as unknown as Section,
      ],
      deps({}, { ffmpeg: { probeUnavailableReason: 'no ffprobe' } as unknown as AbstractFFmpeg })
    );

    expect(result.wlk).toEqual([null]);
  });
});
