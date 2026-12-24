import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import { layoutToFilters, type LayoutEnv } from '@/editor/presets/layout';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { walkthroughPlace, walkthroughRect } from '@/core/layout/walkthrough-geometry';
import { containFit } from '@/core/layout/comparison-geometry';
import { SectionLayoutSchema } from '@/schemas/layout.schemas';
import { WALKTHROUGH_MAX_STEPS, WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { validateLayouts } from '@/services/layout-validation';
import type { TemplateDescriptor } from '@/schemas/template.schemas';

// The single-pane `walkthrough` layout: one capture, redacted first, trimmed, contain-fitted into its pane and
// overlaid on the section frame at the pane origin. Its geometry reproduces the walkthrough partial's scale + pad.

const FRAME = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const RECT = { x: 100, y: 60, w: 200, h: 120 };
const RAW = 'input:wlk_0';

function layout(overrides: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv {
  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 6,
    self: 'walkthrough',
    sections: [],
    input: (key) => `input:${key}`,
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

const values = (chains: FilterGraphChain[]): string[] =>
  chains.flatMap((chain) => chain.filters.map((f) => `${f.type}=${f.value ?? ''}`));
const readers = (chains: FilterGraphChain[], label: string) => chains.filter((c) => c.inputs?.includes(label));

describe('walkthrough layout', () => {
  it('is a section layout', () => {
    expect(SectionLayoutSchema.parse({ type: 'walkthrough', source: 'capture.webm' }).type).toBe('walkthrough');
    expect(() => WalkthroughLayoutSchema.parse({ type: 'walkthrough', source: 'a.webm', duration: 4 })).toThrow();
  });

  it("walkthroughRect reproduces the partial's pane", () => {
    expect(walkthroughRect(layout(), FRAME)).toEqual({ x: 32, y: 152, w: 1216, h: 444 });
    expect(walkthroughRect(layout({ geometry: { ...GEOMETRY, top: 84, pane: [288, 616] } }), FRAME)).toEqual({
      x: 32,
      y: 84,
      w: 288,
      h: 616,
    });
  });

  // FFmpeg's pad rounds an odd side down for 4:2:0 video: a picture fitted to 725 would not go into its 724.
  it('keeps the pane on even sides', () => {
    const odd = layout({ geometry: { padding: 81, top: 152, pane: [725, 543] } });

    expect(walkthroughRect(odd, FRAME)).toEqual({ x: 81, y: 152, w: 724, h: 542 });
    expect(walkthroughRect(layout({ geometry: { top: 151, bottom: 124 } }), FRAME)).toEqual({
      x: 0,
      y: 151,
      w: 1280,
      h: 444,
    });
    expect(walkthroughPlace(odd, { width: 1280, height: 720, sizes: [{ w: 1024, h: 768 }] }).fit).toMatchObject({
      w: 722,
      h: 542,
    });
  });

  it('places the capture with its probed size first, then its declared size', () => {
    const declared = layout({ size: [640, 480] });

    expect(walkthroughPlace(declared, { width: 1280, height: 720 }).size).toEqual({ w: 640, h: 480 });
    expect(walkthroughPlace(declared, { width: 1280, height: 720, sizes: [{ w: 1280, h: 720 }] }).size).toEqual({
      w: 1280,
      h: 720,
    });
    expect(walkthroughPlace(layout(), { width: 1280, height: 720 })).toEqual({
      rect: { x: 32, y: 152, w: 1216, h: 444 },
      size: null,
      fit: null,
    });
  });

  it('the capture is contain-fitted into the pane and overlaid at its origin', () => {
    const chains = walkthroughGraph(layout(), env({ sizes: [{ w: 1280, h: 720 }] }));
    const fit = containFit({ w: 1280, h: 720 }, { w: 1216, h: 444 });
    const all = values(chains);

    expect(all).toContain(`scale=${fit.w}:${fit.h}:flags=lanczos`);
    expect(all).toContain(`pad=1216:444:${fit.x}:${fit.y}:0x0c0d11`);
    expect(all).toContain('overlay=32:152');
    expect(readers(chains, RAW)).toHaveLength(1);
    expect(all).toContain('trim=start=0:duration=6');
    expect(all).toContain('fps=30');
  });

  it('falls back to a decrease scale and a centred pad without a known size', () => {
    const all = values(walkthroughGraph(layout({ trim: { from: 1.5 } }), env()));

    expect(all).toContain('scale=1216:444:force_original_aspect_ratio=decrease:force_divisible_by=2');
    expect(all).toContain('pad=1216:444:(ow-iw)/2:(oh-ih)/2:0x0c0d11');
    expect(all).toContain('trim=start=1.5:duration=6');
  });

  it('lowers through layoutToFilters as one graph', () => {
    const [filter] = layoutToFilters(layout(), env());

    expect(filter.type).toBe('graph');
    expect(filter.graph?.[0].outputs).toEqual(['wlk_c']);
  });

  it('cuts the finished screen, marks included, to its rounded corners', () => {
    const rounded = layout({
      geometry: { ...GEOMETRY, radius: 18 },
      focus: { style: 'highlight', steps: [{ at: 1, rect: RECT }] },
    });
    const inputs: Record<string, string | undefined> = {};
    const chains = walkthroughGraph(
      rounded,
      env({
        sizes: [{ w: 1280, h: 720 }],
        input: (key, source) => {
          inputs[key] = 'url' in source ? source.url : undefined;

          return `input:${key}`;
        },
      })
    );
    const drawn = chains.findIndex((chain) => chain.filters.some((filter) => filter.type === 'drawbox'));
    const cut = chains.findIndex((chain) => chain.filters[0].type === 'alphamerge');

    expect(inputs.wlk_k_mask).toBe('panel:w=788,h=444,r=18,c=ffffff,o=1');
    expect(drawn).toBeGreaterThan(0);
    expect(cut).toBeGreaterThan(drawn);
    expect(values(chains)).toContain('overlay=246:152:format=rgb');
    expect(chains.at(-1)).toEqual({ inputs: ['wlk_kb', 'wlk_kr'], filters: [{ type: 'overlay', value: '0:0' }] });
  });

  it('draws the same graph with a radius of 0 as without one', () => {
    const plain = walkthroughGraph(layout(), env());

    expect(walkthroughGraph(layout({ geometry: { ...GEOMETRY, radius: 0 } }), env())).toEqual(plain);
  });

  it('says so and stays square without alphamerge', () => {
    const warn = vi.fn();
    const chains = walkthroughGraph(
      layout({ geometry: { ...GEOMETRY, radius: 18 } }),
      env({ missing: new Set(['alphamerge']), warn })
    );

    expect(chains).toEqual(walkthroughGraph(layout(), env()));
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('[walkthrough_radius_unavailable]'));
  });

  it('refuses a source that is not a media capture', () => {
    expect(() => walkthroughGraph(layout({ source: '#ff0000' }), env())).toThrow(/\[walkthrough\]/);
  });

  it('redact is the first node', () => {
    const chains = walkthroughGraph(layout({ redact: [RECT] }), env({ sizes: [{ w: 1280, h: 720 }] }));
    const first = readers(chains, RAW);

    expect(first).toHaveLength(1);
    expect(first[0].filters.map((f) => f.type)).toEqual(['split']);
    expect(first[0].outputs?.[0]).toBe('wlk_r_base');

    const trim = chains.find((c) => c.filters.some((f) => f.type === 'trim'));

    expect(trim?.inputs).toEqual(['wlk_r']);
    expect(chains.indexOf(first[0])).toBeLessThan(chains.indexOf(trim as FilterGraphChain));
    expect(values(chains)).toContain('scale=13:8:flags=area');
    expect(values(walkthroughGraph(layout({ redact: [RECT], redactBlock: 40 }), env({ sizes: [FRAME] })))).toContain(
      'scale=5:3:flags=area'
    );
  });

  it('redact without a probed size stops', () => {
    expect(() => walkthroughGraph(layout({ redact: [RECT], size: [1280, 720] }), env())).toThrow(/redact_unavailable/);
  });

  it('a redact filter missing from the build stops', () => {
    const missing = new Set(['crop']);

    expect(() => walkthroughGraph(layout({ redact: [RECT] }), env({ sizes: [FRAME], missing }))).toThrow(
      /redact_unavailable/
    );
  });

  it('a redact on a source that is not a capture stops', () => {
    expect(() => walkthroughGraph(layout({ source: '#ff0000', redact: [RECT] }), env())).toThrow(/redact_unavailable/);
  });

  it('validates its source like a pane source', () => {
    const template = (source: string) =>
      ({
        sections: [
          { name: 'walk', type: 'color_background', options: { duration: 2 }, layout: { type: 'walkthrough', source } },
        ],
      }) as unknown as TemplateDescriptor;
    const codes = (source: string) => validateLayouts(template(source)).map((e) => `${e.code}@${e.path}`);

    expect(codes('capture')).toEqual(['unknown_layout_source@sections[0].layout.source']);
    expect(codes('captures/capture.webm')).toEqual([]);
  });

  it('refuses a source that is a colour or a section name at validation', () => {
    const template = (source: string) =>
      ({
        sections: [
          { name: 'card', type: 'color_background', options: { duration: 2, backgroundColor: '#101010' } },
          { name: 'walk', type: 'color_background', options: { duration: 2 }, layout: { type: 'walkthrough', source } },
        ],
      }) as unknown as TemplateDescriptor;
    const codes = (source: string) => validateLayouts(template(source)).map((e) => `${e.code}@${e.path}`);

    expect(codes('#ff0000')).toEqual(['walkthrough_source_not_capture@sections[1].layout.source']);
    expect(codes('card')).toEqual(['walkthrough_source_not_capture@sections[1].layout.source']);
    expect(codes('walk')).toEqual(['walkthrough_source_not_capture@sections[1].layout.source']);
    expect(codes('captures/capture.webm')).toEqual([]);
  });

  it("accepts a project_video section naming itself: it shows the section's own recording", () => {
    const template = (type: string) =>
      ({
        sections: [
          { name: 'before', type, options: { duration: 2 }, layout: { type: 'walkthrough', source: 'before' } },
        ],
      }) as unknown as TemplateDescriptor;
    const codes = (type: string) => validateLayouts(template(type)).map((e) => `${e.code}@${e.path}`);

    expect(codes('project_video')).toEqual([]);
    expect(codes('color_background')).toEqual(['walkthrough_source_not_capture@sections[0].layout.source']);
  });

  it("draws a project_video section's own recording, read like the section's clip", () => {
    const sections = [{ name: 'before', type: 'project_video' }];
    const inputs: unknown[] = [];
    const graph = walkthroughGraph(
      layout({ source: 'before' }),
      env({
        self: 'before',
        sections,
        input: (key, media) => {
          inputs.push({ key, media });

          return `input:${key}`;
        },
      })
    );

    expect(inputs).toEqual([{ key: 'wlk_0', media: { clip: 'before' } }]);
    expect(readers(graph, RAW)).toHaveLength(1);
    // Another project_video section is still no capture of this one.
    expect(() =>
      walkthroughGraph(
        layout({ source: 'before' }),
        env({ self: 'after', sections: [...sections, { name: 'after', type: 'project_video' }] })
      )
    ).toThrow(/not a capture/);
  });

  it.each([
    ['padding wider than a portrait frame', { orientation: 'portrait' }, { padding: 400 }],
    ['a top and bottom that meet', {}, { top: 400, bottom: 400 }],
    ['a fixed pane of no width', {}, { pane: [2, 200] }],
  ])('refuses geometry that leaves the pane no room: %s', (_label, global, geometry) => {
    const template = {
      global,
      sections: [
        {
          name: 'walk',
          type: 'color_background',
          options: { duration: 2 },
          layout: { type: 'walkthrough', source: 'captures/capture.webm', geometry },
        },
      ],
    } as unknown as TemplateDescriptor;
    const errors = validateLayouts(template);

    expect(errors.map((e) => `${e.code}@${e.path}`)).toEqual([
      'walkthrough_pane_collapsed@sections[0].layout.geometry',
    ]);
    expect(errors[0]).toMatchObject({ kind: 'judgement' });
    expect(errors[0].message).toMatch(/-?\d+x-?\d+/);
    expect(errors[0].hint).toContain('padding');
  });

  it('accepts the geometry the evidence partial gives', () => {
    const template = {
      sections: [
        {
          name: 'walk',
          type: 'color_background',
          options: { duration: 2 },
          layout: { type: 'walkthrough', source: 'captures/capture.webm', geometry: GEOMETRY },
        },
      ],
    } as unknown as TemplateDescriptor;

    expect(validateLayouts(template)).toEqual([]);
  });

  it('takes up to twelve focus steps and refuses a thirteenth', () => {
    const steps = (count: number) => Array.from({ length: count }, (_, index) => ({ at: index + 1, rect: RECT }));
    const parse = (count: number) =>
      WalkthroughLayoutSchema.safeParse({
        type: 'walkthrough',
        source: 'capture.webm',
        focus: { style: 'highlight', steps: steps(count) },
      }).success;

    expect(WALKTHROUGH_MAX_STEPS).toBe(12);
    expect([4, 5, 12].map(parse)).toEqual([true, true, true]);
    expect(parse(13)).toBe(false);
  });

  it('draws the step highlight on the composed frame, after the overlay', () => {
    const focus = { style: 'highlight', steps: [{ at: 0.5, rect: RECT }] };
    const chains = walkthroughGraph(layout({ focus }), env({ sizes: [{ w: 1280, h: 720 }] }));
    const last = chains.at(-1) as FilterGraphChain;

    expect(last.filters[0]).toEqual({ type: 'overlay', value: '32:152' });
    expect(last.filters.slice(1).length).toBeGreaterThan(0);
    expect(last.filters.slice(1).every((f) => f.type === 'drawbox')).toBe(true);
  });

  it('a focus without a known capture size warns and draws the plain pane', () => {
    const warn = vi.fn();
    const focus = { style: 'highlight', steps: [{ at: 0.5, rect: RECT }] };
    const plain = walkthroughGraph(layout(), env());

    expect(walkthroughGraph(layout({ focus }), env({ warn }))).toEqual(plain);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/\[walkthrough_focus_unavailable\]/));
  });
});
