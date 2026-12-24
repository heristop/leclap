import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { Filter, Section } from '@/core/types';
import { cropWindow } from '@/core/layout/comparison-crop';
import { comparisonColumns, comparisonRects } from '@/core/layout/comparison-geometry';
import { applyComparisonDurations, comparisonHoldSpan, comparisonTimeline } from '@/core/layout/comparison-timeline';
import { probeComparisonSources, type ComparisonProbeDeps } from '@/director/comparison-probe';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { mapCaptureRect } from '@/editor/presets/layout-comparison';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import type { TemplateDescriptor } from '@/schemas/template.schemas';
import { validateLayouts } from '@/services/layout-validation';

// Close-ups of a wide screen: two regions one above the other (`geometry.arrange`, `panes[].crop`), read on one frame
// (`still`).

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const CAPTURE = { w: 640, h: 360 };
const CROP = { x: 200, y: 100, w: 120, h: 40 };
const INPUTS: Record<string, number> = { cmp_0: 1, cmp_1: 2 };

function layout(overrides: Record<string, unknown> = {}, pane: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 3,
    panes: [
      { source: 'a.webm', ...pane },
      { source: 'b.webm', ...pane },
    ],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 10,
    duration: 3,
    self: 'cmp',
    sections: [],
    sizes: [CAPTURE, CAPTURE],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

function text(filter: Filter): string {
  if (filter.graph) return renderFilterGraph(filter.graph, text, (key) => INPUTS[key]);

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

const graphOf = (l: ComparisonLayout, e = env()) => layoutToFilters(l, e).map(text).join(',');

describe('stacked panes', () => {
  const stack = { arrange: 'stack', padding: 40, gap: 80, top: 120, bottom: 40 };

  it('lays the after under the before, each as wide as the padding leaves', () => {
    expect(comparisonRects(layout({ geometry: stack }), FRAME, 'landscape')).toEqual([
      { x: 40, y: 120, w: 1200, h: 240 },
      { x: 40, y: 440, w: 1200, h: 240 },
    ]);
  });

  it('centres a fixed pane, and scales with the frame', () => {
    const fixed = layout({ geometry: { ...stack, pane: [1000, 200] } });

    expect(comparisonRects(fixed, { w: 1920, h: 1080 }, 'landscape')).toEqual([
      { x: 210, y: 180, w: 1500, h: 300 },
      { x: 210, y: 600, w: 1500, h: 300 },
    ]);
  });

  it('gives the pane of a fit its half of the height', () => {
    const fit = layout({ geometry: { ...stack, pane: 'fit' } }, { size: [1200, 400] });

    expect(comparisonRects(fit, FRAME, 'landscape')[0]).toEqual({ x: 280, y: 120, w: 720, h: 240 });
  });

  it('never takes the phone panes of a portrait comparison, nor a column', () => {
    const portrait = layout({ geometry: { ...stack, columns: 'right', pane: [600, 200] } });

    expect(comparisonRects(layout({ geometry: stack }), FRAME, 'portrait')[0].w).toBe(1200);
    expect(comparisonColumns(portrait, FRAME, 'landscape')).toBeNull();
  });

  it('is refused with a wipe', () => {
    expect(() => graphOf(layout({ geometry: stack, reveal: 'wipe' }))).toThrow(/comparison_stack_wipe/);
  });
});

describe('cropped panes', () => {
  it('grows the region to the shape of the pane, around its centre', () => {
    expect(cropWindow(CROP, { w: 1200, h: 240 }, CAPTURE)).toEqual({ x: 160, y: 100, w: 200, h: 40 });
    expect(cropWindow(CROP, { w: 300, h: 300 }, CAPTURE)).toEqual({ x: 200, y: 60, w: 120, h: 120 });
  });

  it('keeps the window inside the capture, on even sides', () => {
    expect(cropWindow({ x: 601, y: 331, w: 39, h: 29 }, { w: 1200, h: 240 }, CAPTURE)).toEqual({
      x: 490,
      y: 330,
      w: 150,
      h: 30,
    });
    expect(cropWindow({ x: 0, y: 0, w: 640, h: 300 }, { w: 1200, h: 240 }, CAPTURE)).toEqual({
      x: 0,
      y: 0,
      w: 640,
      h: 300,
    });
  });

  it('only evens the region when the capture size is unknown', () => {
    expect(cropWindow({ x: 11, y: 7, w: 33, h: 21 }, { w: 1200, h: 240 }, null)).toEqual({ x: 10, y: 6, w: 34, h: 22 });
  });

  it('cuts after the redaction and the trim, before the fit', () => {
    const redact = [{ x: 210, y: 110, w: 20, h: 10 }];
    const graph = graphOf(layout({ geometry: { arrange: 'stack', pane: [1200, 240] } }, { crop: CROP, redact }));
    const at = (part: string) => graph.indexOf(part);

    expect(at('[cmp_r0]trim=')).toBeGreaterThan(at('[1:v]split'));
    expect(at('crop=200:40:160:100')).toBeGreaterThan(at('[cmp_r0]trim='));
    expect(at('scale=1200:240')).toBeGreaterThan(at('crop=200:40:160:100'));
  });

  it('maps a graphic of the capture through the crop', () => {
    const cropped = layout({ geometry: { arrange: 'stack', top: 100, pane: [1200, 240] } }, { crop: CROP });

    // 6 output px per capture px; the region starts 40 px into the 200 px window.
    expect(mapCaptureRect(cropped, { pane: 0, rect: [200, 110, 120, 10], inset: 0 }, env())).toEqual({
      x: 280,
      y: 160,
      w: 720,
      h: 60,
    });
  });
});

describe('a still', () => {
  it('lasts its duration, held throughout, and gives the hold cues', () => {
    const still = layout({ still: 1.5 });
    const { descriptor } = applyComparisonDurations({ sections: [{ name: 'c', layout: still }] }, 10);

    expect(comparisonTimeline(still, 10)).toMatchObject({ total: 3, overview: 0, zoom: null });
    expect(comparisonHoldSpan(still, 10)).toEqual({ from: 0, to: 3 });
    expect(descriptor.sections[0]).toMatchObject({ options: { duration: 3 }, cues: { hold: 0, 'hold-end': 3 } });
  });

  it('reads one frame, that many seconds after the trim', () => {
    expect(graphOf(layout({ still: 1.5 }, { trim: { from: 2 } }))).toContain('trim=start=3.5,trim=end_frame=1');
  });

  it('shows that frame, cropped, from the first frame of the section to the last', () => {
    // The capture turns from red to green after 1 s, but for a blue mark inside the crop.
    const source =
      `color=red:s=640x360:r=10:d=3,drawbox=c=green:t=fill:enable='gte(t,1)',` +
      'drawbox=x=240:y=100:w=40:h=40:c=blue:t=fill';
    const graph = graphOf(
      layout({ still: 1.5, geometry: { arrange: 'stack', top: 100, gap: 60, pane: [1200, 240] } }, { crop: CROP })
    );
    const raw = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        'color=white:s=1280x720:r=10:d=3',
        '-f',
        'lavfi',
        '-i',
        source,
        '-f',
        'lavfi',
        '-i',
        source,
        '-filter_complex',
        `[0:v]${graph},select='eq(n\\,0)+eq(n\\,29)',format=rgb24`,
        '-fps_mode',
        'passthrough',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 25 }
    );
    const frame = FRAME.w * FRAME.h * 3;
    const at = (n: number, x: number, y: number) => {
      const offset = n * frame + (y * FRAME.w + x) * 3;

      return ['red', 'green', 'blue'].filter((_, channel) => raw[offset + channel] > 90).join('+');
    };

    expect(raw).toHaveLength(2 * frame);

    for (const n of [0, 1]) {
      expect(at(n, 640, 220), 'the mark, before').toBe('blue');
      expect(at(n, 640, 520), 'the mark, after').toBe('blue');
      expect(at(n, 200, 220), 'the capture after the change').toBe('green');
      expect(at(n, 20, 220), 'the section frame').toBe('red+green+blue');
    }
  }, 60_000);

  it.each([
    ['hold', { still: 1, hold: { at: 1, for: 1 } }, 'comparison_still_alone'],
    ['a wipe', { still: 1, reveal: 'wipe' }, 'comparison_still_alone'],
    ['slow motion', { still: 1, slowmo: { at: 1, span: 1, factor: 0.5 } }, 'comparison_still_alone'],
  ])('refuses %s, in the validation and in the render', (_name, overrides, code) => {
    const refused = layout(overrides);
    const template = { sections: [{ name: 'c', type: 'color_background', layout: refused }] };

    expect(validateLayouts(template as unknown as TemplateDescriptor).map((error) => error.code)).toContain(code);
    expect(() => graphOf(refused)).toThrow(code);
  });
});

describe('a crop on its capture', () => {
  const crops = (crop: object) => layout({}, { crop, size: [640, 360] });
  const errorsOf = (l: ComparisonLayout) =>
    validateLayouts({
      sections: [{ name: 'c', type: 'color_background', layout: l }],
    } as unknown as TemplateDescriptor).map(({ code, path }) => [code, path]);

  it('takes no focus: it is the close-up', () => {
    expect(errorsOf(layout({ focus: { rect: [0, 0, 10, 10] }, hold: { at: 1, for: 1 } }, { crop: CROP }))[0][0]).toBe(
      'comparison_crop_alone'
    );
  });

  it('is refused by the validation past the declared size', () => {
    expect(errorsOf(crops(CROP))).toEqual([]);
    expect(errorsOf(crops({ x: 600, y: 0, w: 60, h: 20 }))[0]).toEqual([
      'comparison_crop_outside_source',
      'sections[0].layout.panes[0].crop',
    ]);
  });

  it('is refused before the render past the probed size, and a still past the end of the capture', async () => {
    const probe = (l: ComparisonLayout) =>
      probeComparisonSources([{ name: 'c', type: 'color_background', layout: l } as unknown as Section], {
        ffmpeg: { probeUnavailableReason: null } as ComparisonProbeDeps['ffmpeg'],
        userVideoPaths: { a: '/a.webm', b: '/b.webm' },
        sourceInfos: async () =>
          ({ width: 640, height: 360, duration: 2 }) as Awaited<ReturnType<ComparisonProbeDeps['sourceInfos']>>,
      });
    const bound = (overrides: object, pane: object) =>
      layout({
        panes: [
          { source: 'a', ...pane },
          { source: 'b', ...pane },
        ],
        ...overrides,
      });

    await expect(probe(bound({ still: 1 }, { crop: CROP }))).resolves.toBeDefined();
    await expect(probe(bound({ still: 1 }, { crop: { x: 600, y: 0, w: 60, h: 20 } }))).rejects.toThrow(
      /comparison_rect_outside_source.*panes\[0\]\.crop/
    );
    await expect(probe(bound({ still: 2.5 }, {}))).rejects.toThrow(/comparison_source_too_short.*still 2.5s/);
  });
});
