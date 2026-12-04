import { describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { KineticBlockSchema, type KineticBlock } from '@/schemas/kinetic.schemas';
import { SectionLayoutSchema, type SectionLayout } from '@/schemas/layout.schemas';
import { kineticToFilters } from '@/editor/presets/kinetic';
import { fillGraph, gradientEndpoints, sweepX, type FillEnv } from '@/editor/presets/kinetic-fill';
import { layoutToFilters, splitRects, wipeEdge, type LayoutEnv } from '@/editor/presets/layout';
import { renderFilterGraph, graphReadsInputs } from '@/editor/utils/filter-graph';
import { classifyLayoutSource } from '@/core/layout/sources';
import { engineCapabilities, hasFilter } from '@/editor/utils/filter-compat';
import { compositingContext, createExtraInputs } from '@/editor/presets/registry';
import { TemplateValidator } from '@/services/TemplateValidator';
import { validateLayouts } from '@/services/layout-validation';
import { assertWipeable } from '@/editor/presets/layout-comparison-wipe';
import type { TemplateDescriptor } from '@/schemas/template.schemas';

const FRAME = { width: 1280, height: 720, fps: 30, duration: 3, seed: 7, energy: 1 };

// Renders a filter the way FilterManager would for these engine-built shapes (type=value / k=v pairs).
function render(filter: Filter): string {
  if (filter.graph) {
    return renderFilterGraph(filter.graph, render, (key) => ({ layout_0: 2, layout_1: 3, layout_2: 4 })[key]);
  }

  if (filter.values) {
    return `${filter.type}=${Object.entries(filter.values)
      .map(([k, v]) => `${k}=${String(v)}`)
      .join(':')}`;
  }

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

function fillEnv(overrides: Partial<FillEnv> = {}): FillEnv {
  return { width: 1280, height: 720, fps: 30, duration: 3, prefix: 'kin0_', color: (c) => c, ...overrides };
}

function block(overrides: Partial<KineticBlock>): KineticBlock {
  return KineticBlockSchema.parse({ text: { en: 'Make it shine' }, preset: 'cascade', ...overrides });
}

describe('kinetic fill (mask lowering)', () => {
  const filled = block({ fill: { gradient: { from: '#FF0000', to: '#0000FF' }, sweep: { delay: 1 } } });

  it('lowers to one sub-graph: base, white mask, gradient + shimmer, alphamerge, overlay', () => {
    const filters = kineticToFilters(filled, { ...FRAME, text: 'Make it shine', fill: fillEnv() });

    expect(filters).toHaveLength(1);

    const text = render(filters[0]);
    const chains = text.split(';');

    expect(chains[0]).toMatch(/^null\[kin0_b\]$/);
    expect(chains[1]).toMatch(/^color=c=black:s=1280x720:r=30:d=3,format=gray,drawtext=/);
    expect(chains[1]).toContain("lutyuv=y='clip((val-16)*255/219,0,255)'[kin0_m]");
    expect(chains[2]).toMatch(/^gradients=s=1280x720:c0=#FF0000:c1=#0000FF:nb_colors=2:x0=\d+:y0=\d+:x1=\d+:y1=\d+/);
    expect(text).toContain('[kin0_f][kin0_m]alphamerge[kin0_t]');
    expect(text.endsWith('[kin0_b][kin0_t]overlay=0:0')).toBe(true);
    expect(graphReadsInputs(filters[0].graph ?? [])).toBe(false);
  });

  it('keeps per-unit timing: every mask unit carries the visible unit expressions, in white', () => {
    const visible = kineticToFilters(filled, { ...FRAME, text: 'Make it shine' });
    const masked = kineticToFilters(filled, { ...FRAME, text: 'Make it shine', fill: fillEnv() })[0];
    const maskUnits = (masked.graph?.[1].filters ?? []).filter((f) => f.type === 'drawtext');

    expect(maskUnits).toHaveLength(visible.length);

    for (const [i, unit] of maskUnits.entries()) {
      const { fontcolor, ...rest } = unit.values as Record<string, unknown>;
      const { fontcolor: _color, ...expected } = visible[i].values as Record<string, unknown>;

      expect(fontcolor).toBe('white');
      expect(rest).toEqual(expected);
    }
  });

  it('is deterministic', () => {
    const a = render(kineticToFilters(filled, { ...FRAME, text: 'Make it shine', fill: fillEnv() })[0]);
    const b = render(kineticToFilters(filled, { ...FRAME, text: 'Make it shine', fill: fillEnv() })[0]);

    expect(a).toBe(b);
  });

  it('draws effects as an invisible face under the fill, texture through an extra input', () => {
    const textured = block({ fill: { texture: 'gold.jpg' }, effect: { shadow: true } });
    const graph = kineticToFilters(textured, {
      ...FRAME,
      text: 'Gold',
      fill: fillEnv({ texture: () => 'input:kinetic0_texture' }),
    })[0].graph;
    const base = graph?.[0].filters ?? [];

    expect(base.every((f) => f.type === 'drawtext' && String(f.values?.fontcolor).endsWith('@0'))).toBe(true);
    expect(base[0].values).toHaveProperty('shadowcolor');
    expect(graph?.[2].inputs).toEqual(['input:kinetic0_texture']);
    expect(graphReadsInputs(graph ?? [])).toBe(true);
  });

  it('stays solid without a fill environment (the build has no alphamerge)', () => {
    const filters = kineticToFilters(filled, { ...FRAME, text: 'Make it shine' });

    expect(filters.every((f) => !f.graph)).toBe(true);
  });

  it('sweeps a soft band with a smoothstep, repeating when `every` is set', () => {
    expect(sweepX({ duration: 1, delay: 2 }, 0, 40, 1280)).toBe(
      'if(lt(t,2),-40,-40+1320*clip((t-2)/1,0,1)*clip((t-2)/1,0,1)*(3-2*clip((t-2)/1,0,1)))'
    );
    expect(sweepX({ every: 3 }, 0.5, 40, 1280)).toContain('mod(t-0.5,3)');
  });

  it('spans the gradient over the block box, inside the frame', () => {
    expect(gradientEndpoints(90, { x: 100, y: 200, w: 400, h: 100 }, fillEnv())).toBe('x0=100:y0=250:x1=500:y1=250');
    expect(gradientEndpoints(180, { x: -50, y: -10, w: 100, h: 2000 }, fillEnv())).toBe('x0=0:y0=0:x1=0:y1=719');
  });

  it('fillGraph without a gradient or texture fills with the block colour', () => {
    const parts = { base: [], mask: [], box: { x: 0, y: 0, w: 10, h: 10 }, landed: 1, solid: '#ABCDEF' };

    expect(render(fillGraph({ sweep: {} }, parts, fillEnv()))).toContain('color=c=#ABCDEF:s=1280x720');
  });
});

describe('capability gating', () => {
  it('advertises masks on full builds and on the device allowlist (alphamerge)', () => {
    expect(hasFilter(engineCapabilities({}), 'alphamerge')).toBe(true);
    expect(hasFilter(engineCapabilities({ codecConfig: { videoCodec: 'libopenh264' } } as never), 'alphamerge')).toBe(
      true
    );
    expect(hasFilter({ ...engineCapabilities({}), deviceFilters: new Set(['overlay']) }, 'alphamerge')).toBe(false);
  });

  it('a compositing context registers extra inputs once per key and sanitises colours', () => {
    const extras = createExtraInputs();
    const ctx = compositingContext({
      config: {},
      features: null,
      extras,
      formatColor: (c) => c,
      warn: () => undefined,
    });

    expect(ctx.input('a', { url: 'x.png', still: true })).toBe('input:a');
    expect(ctx.input('a', { url: 'y.png', still: true })).toBe('input:a');
    expect(extras.size).toBe(1);
    expect(ctx.color('#fff:x=1,evil')).toBe('#fffx1evil');
  });
});

describe('section layouts', () => {
  const sections = [
    { name: 'intro', type: 'color_background', options: { backgroundColor: '#112233' } },
    { name: 'photo', type: 'image_background', options: { pictureUrl: 'bg.jpg' } },
    { name: 'clip', type: 'project_video' },
    { name: 'form', type: 'form' },
  ];

  function env(): LayoutEnv {
    return {
      width: 1280,
      height: 720,
      fps: 30,
      duration: 4,
      self: 'intro',
      sections,
      input: (key) => `input:${key}`,
      color: (c) => c,
    };
  }

  it('resolves pane sources by the section conventions', () => {
    expect(classifyLayoutSource('intro', sections, 'other')).toEqual({ kind: 'color', color: '#112233' });
    expect(classifyLayoutSource('photo', sections, 'x')).toEqual({ kind: 'media', url: 'bg.jpg', still: true });
    expect(classifyLayoutSource('clip', sections, 'x')).toEqual({ kind: 'clip', section: 'clip' });
    expect(classifyLayoutSource('intro', sections, 'intro')).toEqual({ kind: 'self' });
    expect(classifyLayoutSource('#FF0000', sections, 'x')).toEqual({ kind: 'color', color: '#FF0000' });
    expect(classifyLayoutSource('https://a/b.mp4', sections, 'x')).toEqual({
      kind: 'media',
      url: 'https://a/b.mp4',
      still: false,
    });
    expect(classifyLayoutSource('form', sections, 'x')).toBeNull();
    expect(classifyLayoutSource('nothing', sections, 'x')).toBeNull();
  });

  it('splits panes with ratio and gap into even rectangles', () => {
    const layout = SectionLayoutSchema.parse({ type: 'split', sources: ['a.png', 'b.png'], ratio: 0.3, gap: 10 });

    expect(splitRects(layout as never, 1280, 720)).toEqual([
      { x: 0, y: 0, w: 382, h: 720 },
      { x: 392, y: 0, w: 888, h: 720 },
    ]);
  });

  it('lowers a split to cover-fitted panes overlaid on the section frame (static, no masks)', () => {
    const layout: SectionLayout = {
      type: 'split',
      sources: ['intro', 'photo', 'clip'],
      direction: 'vertical',
      divider: { color: '#FFFFFF' },
    };
    const text = render(layoutToFilters(layout, env())[0]);

    expect(text).toMatch(/^split=2\[lay_c\]\[lay_self0\];/);
    expect(text).toContain('[lay_self0]scale=1280:240:force_original_aspect_ratio=increase,crop=1280:240,setsar=1');
    expect(text).toContain('[3:v]fps=30,scale=1280:240');
    expect(text).toContain('[lay_o1][lay_p2]overlay=0:480,drawbox=');
    expect(text).not.toContain('alphamerge');
  });

  it('lowers a before/after wipe to pad + per-frame crop + overlay, deterministic', () => {
    const layout: SectionLayout = {
      type: 'before-after',
      before: 'photo',
      after: 'clip',
      wipe: { at: 1, duration: 1, direction: 'left', ease: 'linear' },
    };
    const text = render(layoutToFilters(layout, env())[0]);
    const edge = wipeEdge(layout.wipe, 1280);

    expect(edge).toBe('2*floor(1280*(1-(0+1*(if(lt(t,1),0,if(lt(t,2),(t-1)/1,1)))))/2)');
    expect(text).toContain('pad=w=2560:h=720:x=0:y=0[lay_p1]');
    expect(text).toContain(`crop=w=1280:h=720:x='${edge}':y=0[lay_a]`);
    expect(text).toContain(`overlay=x='${edge}':y=0`);
    expect(render(layoutToFilters(layout, env())[0])).toBe(text);
  });

  it('runs media and clip panes at the section frame rate, so the wipe crop and overlay step together', () => {
    // A still loops at the image demuxer's 25 fps: a crop timed on that leg drifts from the 30 fps overlay
    // and the revealed picture snaps back every few frames.
    const layout: SectionLayout = { type: 'before-after', before: 'photo', after: 'clip', wipe: { at: 1 } };
    const text = render(layoutToFilters(layout, env())[0]);
    const panes = text.split(';').filter((chain) => /^\[\d+:v\]/.test(chain));

    expect(panes.length).toBeGreaterThan(0);
    for (const pane of panes) expect(pane).toMatch(/^\[\d+:v\]fps=30,scale=/);
  });

  it.each<[string, SectionLayout]>([
    ['split', { type: 'split', sources: ['take', 'photo'] }],
    ['before-after', { type: 'before-after', before: 'take', after: 'photo', wipe: { at: 1 } }],
  ])('draws a %s pane named by a --video binding from the bound capture, not black', (_type, layout) => {
    const urls: string[] = [];
    const bound: LayoutEnv = {
      ...env(),
      bindings: { take: '/w/raw/take.webm' },
      input: (key, source) => {
        urls.push('url' in source ? source.url : '');

        return `input:${key}`;
      },
    };
    const text = render(layoutToFilters(layout, bound)[0]);

    expect(urls).toContain('/w/raw/take.webm');
    expect(text).not.toContain('c=black');
  });

  it('validates sources, section types and wipe timing', () => {
    const result = new TemplateValidator().validateTemplate({
      sections: [
        { name: 'intro', type: 'color_background', options: { duration: 2 } },
        {
          name: 'cmp',
          type: 'color_background',
          options: { duration: 2 },
          layout: { type: 'before-after', before: 'intro', after: 'intr', wipe: { at: 3 } },
        },
        { name: 'ask', type: 'form', layout: { type: 'split', sources: ['intro', '#000000'] } },
      ],
    });
    const codes = (result.errors ?? []).map((e) => `${e.code}@${e.path}`);

    expect(codes).toContain('unknown_layout_source@sections[1].layout.after');
    expect(codes).toContain('layout_wipe_out_of_range@sections[1].layout.wipe.at');
    expect(codes).toContain('layout_unsupported_section@sections[2].layout');
  });
});

describe('comparison layout schema', () => {
  const design = {
    type: 'comparison',
    panes: [
      {
        source: 'before.webm',
        trim: { from: 0.5 },
        fit: 'contain',
        radius: 12,
        label: 'Avant',
        chip: 'v1',
        accent: '#FF0000',
      },
      { source: 'after.webm', size: [393, 851] },
    ],
    orientation: 'auto',
    duration: 8,
    hold: { at: 3, for: 2 },
    focus: { rect: [40, 600, 420, 120], space: 'source', ramp: 0.4, scale: 2, mode: 'overview-then-focus' },
    slowmo: { at: 1, span: 2, factor: 0.5 },
    spotlight: { rect: [0, 0, 100, 100], dim: 0.6, color: '#000000' },
    geometry: { padding: 24, pane: [592, 444], letterbox: '#111111', portrait: { top: 60 }, landscape: { gap: 20 } },
  };

  it('accepts the comparison layout of the design', () => {
    expect(SectionLayoutSchema.safeParse(design).success).toBe(true);
  });

  it('rejects three panes', () => {
    const panes = [...design.panes, { source: 'third.webm' }];
    expect(SectionLayoutSchema.safeParse({ ...design, panes }).success).toBe(false);
  });

  it('rejects slowmo.factor 1', () => {
    expect(SectionLayoutSchema.safeParse({ ...design, slowmo: { at: 1, span: 2, factor: 1 } }).success).toBe(false);
  });

  it('rejects unknown keys at every level', () => {
    expect(SectionLayoutSchema.safeParse({ ...design, extra: 1 }).success).toBe(false);
    expect(SectionLayoutSchema.safeParse({ ...design, geometry: { portrait: { nope: 1 } } }).success).toBe(false);
  });
});

describe('comparison layout validation', () => {
  function template(extra: Record<string, unknown>): TemplateDescriptor {
    return {
      sections: [
        {
          name: 'cmp',
          type: 'color_background',
          options: { backgroundColor: '#000000' },
          layout: { type: 'comparison', panes: [{ source: '#111111' }, { source: '#222222' }], ...extra },
        },
      ],
    } as unknown as TemplateDescriptor;
  }

  it.each([
    ['comparison_hold_out_of_range', { duration: 3, hold: { at: 3, for: 1 } }],
    [
      'comparison_focus_window',
      { duration: 3, hold: { at: 0.2, for: 1 }, focus: { rect: [0, 0, 10, 10], space: 'source' } },
    ],
    ['comparison_slowmo_out_of_range', { duration: 3, slowmo: { at: 2.8, span: 0.6, factor: 0.5 } }],
    [
      'comparison_spotlight_needs_hold',
      { duration: 3, spotlight: { rect: [0, 0, 10, 10], space: 'source', follow: true } },
    ],
  ])('reports %s', (code, extra) => {
    const errors = validateLayouts(template(extra));

    expect(errors[0]).toMatchObject({ code, kind: 'judgement' });
    expect(errors[0].hint).toBeTruthy();
  });

  it.each([
    ['a landscape top and bottom that meet', {}, { top: 400, bottom: 400 }, undefined],
    [
      'landscape panes squeezed out of a portrait frame',
      { orientation: 'portrait' },
      { padding: 300, gap: 200 },
      'landscape',
    ],
  ])('refuses geometry that leaves a pane no room: %s', (_label, global, geometry, orientation) => {
    const descriptor = template({ duration: 3, geometry, ...(orientation && { orientation }) });
    const errors = validateLayouts({ ...descriptor, global } as TemplateDescriptor);

    expect(errors.map((error) => error.code)).toEqual(['comparison_pane_collapsed']);
    expect(errors[0]).toMatchObject({ path: 'sections[0].layout.geometry', kind: 'judgement' });
    expect(errors[0].message).toMatch(/\d+x-?\d+/);
  });

  const RECTS = [
    [0, 0, 10, 10],
    [0, 0, 20, 20],
  ];

  it.each<[string, string, Record<string, unknown>]>([
    ['comparison_wipe_rects', 'focus.rects', { focus: { rects: RECTS, space: 'source' } }],
    ['comparison_wipe_rects', 'spotlight.rects', { spotlight: { rects: RECTS, space: 'source' } }],
    ['comparison_wipe_rects', 'outline.rects', { outline: { rects: RECTS } }],
    [
      'comparison_wipe_sizes',
      'declared sizes that differ',
      {
        panes: [
          { source: '#111111', size: [1280, 720] },
          { source: '#222222', size: [1280, 800] },
        ],
      },
    ],
  ])('reports %s on a wipe (%s), with the message the render throws', (code, _label, extra) => {
    const descriptor = template({ duration: 3, hold: { at: 1, for: 1 }, reveal: 'wipe', ...extra });
    const layout = (descriptor.sections as unknown as Array<{ layout: unknown }>)[0].layout;

    const errors = validateLayouts(descriptor);
    const found = errors.find((error) => error.code === code);
    const parsed = SectionLayoutSchema.parse(layout) as Extract<SectionLayout, { type: 'comparison' }>;

    expect(found).toMatchObject({ path: 'sections[0].layout', kind: 'judgement' });
    expect(found?.hint).toBeTruthy();
    expect(() => assertWipeable(parsed)).toThrow(`[${code}] ${found?.message}`);
  });

  it('keeps per-pane rects and differing declared sizes valid side by side', () => {
    const descriptor = template({
      duration: 3,
      hold: { at: 1, for: 1 },
      focus: { rects: RECTS, space: 'source' },
      panes: [
        { source: '#111111', size: [1280, 720] },
        { source: '#222222', size: [1280, 800] },
      ],
    });

    expect(validateLayouts(descriptor).map((error) => error.code)).toEqual([]);
  });

  it('accepts a zoom with no hold: it fills the pass, in after one ramp and out one ramp before the end', () => {
    expect(validateLayouts(template({ duration: 3, focus: { rect: [0, 0, 10, 10], space: 'source' } }))).toEqual([]);
  });

  it('accepts a spotlight with no hold: it lights the whole focus pass, as documented', () => {
    expect(validateLayouts(template({ duration: 3, spotlight: { rect: [0, 0, 10, 10], space: 'source' } }))).toEqual(
      []
    );
  });

  it('accepts the comparison layout of the design', () => {
    expect(
      validateLayouts(
        template({ duration: 8, hold: { at: 3, for: 2 }, focus: { rect: [0, 0, 10, 10], space: 'source' } })
      )
    ).toEqual([]);
  });
});
