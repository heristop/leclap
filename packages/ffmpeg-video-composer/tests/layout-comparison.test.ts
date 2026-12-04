import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter, Section } from '@/core/types';
import { ComparisonLayoutSchema, type ComparisonLayout } from '@/schemas/layout.schemas';
import { comparisonTimeline } from '@/core/layout/comparison-timeline';
import { comparisonOrientation, comparisonRects, type Size } from '@/core/layout/comparison-geometry';
import { comparisonGraph, mapCaptureRect } from '@/editor/presets/layout-comparison';
import { layoutToFilters, sectionLayoutFilters, type LayoutEnv } from '@/editor/presets/layout';
import { resolveFxTarget } from '@/editor/presets/fx-target';
import { lowerStroke } from '@/editor/presets/stroke-graphics';
import type { SugarContext } from '@/editor/presets/sugar-context';
import { GraphicSchema } from '@/schemas/graphics.schemas';
import { renderFilterGraph } from '@/editor/utils/filter-graph';

function layout(overrides: Record<string, unknown> = {}): ComparisonLayout {
  return ComparisonLayoutSchema.parse({
    type: 'comparison',
    duration: 4,
    panes: [{ source: 'a.webm' }, { source: 'b.webm' }],
    ...overrides,
  });
}

function env(overrides: Partial<LayoutEnv> = {}, inputs: string[] = []): LayoutEnv {
  return {
    width: 1280,
    height: 720,
    fps: 30,
    duration: 4,
    self: 'cmp',
    sections: [],
    input: (key) => {
      inputs.push(key);

      return `input:${key}`;
    },
    color: (c) => c.replace('#', '0x'),
    ...overrides,
  };
}

function render(filter: Filter): string {
  if (filter.graph) return renderFilterGraph(filter.graph, render, (key) => inputIndex[key]);

  return filter.value === undefined ? filter.type : `${filter.type}=${filter.value}`;
}

const inputIndex: Record<string, number> = { cmp_0: 1, cmp_1: 2, cmp_mask_0: 3, cmp_mask_1: 4 };

function chainsOf(l: ComparisonLayout, e: LayoutEnv): string[] {
  return layoutToFilters(l, e).flatMap((f) => render(f).split(';'));
}

function graphOf(l: ComparisonLayout, e: LayoutEnv): string {
  return chainsOf(l, e).join(';');
}

function recordUrls(urls: string[]): LayoutEnv['input'] {
  return (key, source) => {
    urls.push('url' in source ? source.url : '');

    return `input:${key}`;
  };
}

const SIZES: (Size | null)[] = [
  { w: 1024, h: 768 },
  { w: 1024, h: 768 },
];

describe('comparison lowering', () => {
  it('ComparisonLayoutSchema accepts reveal side-by-side and wipe, refuses diagonal', () => {
    const base = { type: 'comparison', panes: [{ source: 'a.webm' }, { source: 'b.webm' }], duration: 4 };

    expect(ComparisonLayoutSchema.safeParse({ ...base, reveal: 'side-by-side' }).success).toBe(true);
    expect(ComparisonLayoutSchema.safeParse({ ...base, reveal: 'wipe' }).success).toBe(true);
    expect(ComparisonLayoutSchema.safeParse({ ...base, reveal: 'diagonal' }).success).toBe(false);
  });

  it('trims, fits and overlays both panes at their rectangles', () => {
    const g = graphOf(
      layout({
        panes: [
          { source: 'a.webm', trim: { from: 1.7 } },
          { source: 'b.webm', trim: { from: 1.6 } },
        ],
      }),
      env({ sizes: SIZES })
    );

    expect(g).toContain('trim=start=1.7:duration=4');
    expect(g).toContain('trim=start=1.6:duration=4');
    expect(g).toContain('scale=592:444:flags=lanczos');
    expect(g).toContain('overlay=32:152:eof_action=repeat');
    expect(g).toContain('overlay=656:152:eof_action=repeat');
  });

  it('bakes the hold into each pane, not the section', () => {
    const chains = chainsOf(layout({ hold: { at: 1.8, for: 3 } }), env({ sizes: SIZES }));
    const panes = chains.filter((c) => c.includes('trim='));

    expect(panes).toHaveLength(2);

    for (const pane of panes) expect(pane).toContain('loop=loop=90:size=1:start=55,setpts=N/(30*TB)');

    expect(chains.filter((c) => !c.includes('trim=') && c.includes('loop='))).toEqual([]);
  });

  it('stretches the slow-motion beat with a piecewise setpts before fps', () => {
    const g = graphOf(layout({ slowmo: { at: 3.6, span: 0.4, factor: 0.5 } }), env({ sizes: SIZES }));

    expect(g.indexOf('(T-3.6)/0.5')).toBeGreaterThan(-1);
    expect(g.indexOf('(T-3.6)/0.5')).toBeLessThan(g.indexOf('fps=30'));
  });

  it('draws a hairline border around each pane only when geometry.border is set', () => {
    const plain = graphOf(layout(), env({ sizes: SIZES }));
    const framed = graphOf(
      layout({ geometry: { border: 1, borderColor: '#323337' } }),
      env({ sizes: SIZES, width: 1280, height: 720 })
    );
    const portrait = graphOf(
      layout({ geometry: { border: 1, borderColor: '#323337' } }),
      env({ sizes: SIZES, width: 720, height: 1280 })
    );

    expect(plain).not.toContain('drawbox');
    expect(framed).toContain('drawbox=x=31:y=151:w=594:h=446:color=0x323337:t=1');
    expect(framed).toContain('drawbox=x=655:y=151:w=594:h=446:color=0x323337:t=1');
    expect(portrait).toMatch(/drawbox=x=\d+:y=\d+:w=\d+:h=\d+:color=0x323337:t=1/);
    expect(() => layout({ geometry: { border: 9 } })).toThrow();
  });

  it('letterboxes with the configured colour', () => {
    const g = graphOf(layout({ geometry: { letterbox: '#f7f7f7' } }), env({ sizes: SIZES }));

    expect(g).toMatch(/pad=592:444:\d+:\d+:0xf7f7f7/);
  });

  it('falls back to aspect-preserving scale when the source size is unknown', () => {
    const g = graphOf(layout(), env());

    expect(g).toContain('force_original_aspect_ratio=decrease');
    expect(g).toContain('(ow-iw)/2:(oh-ih)/2');
  });

  it('drops the hold filters when loop is missing', () => {
    const warnings: string[] = [];
    const g = graphOf(
      layout({ hold: { at: 1, for: 1 } }),
      env({ sizes: SIZES, missing: new Set(['loop']), warn: (m) => warnings.push(m) })
    );

    expect(g).not.toContain('loop=');
    expect(g).toContain('eof_action=repeat');
    expect(warnings).toHaveLength(1);
  });

  it('registers a capture path with filter punctuation as an input, never inline', () => {
    const url = '/tmp/a b,c/[x]/before.webm';
    const inputs: string[] = [];
    const urls: string[] = [];
    const e = env({ input: recordUrls(urls) }, inputs);
    const g = graphOf(layout({ panes: [{ source: url }, { source: 'b.webm' }] }), e);

    expect(urls[0]).toBe(url);
    expect(g).not.toContain('a b');
    expect(g).not.toContain('[x]');
  });

  it('fails clearly when no pane resolves, and warns once when one pane has no input', () => {
    expect(() => graphOf(layout(), env({ input: () => null }))).toThrow(/neither pane resolves/);

    const warnings: string[] = [];
    const first = env({ warn: (m) => warnings.push(m), input: (key) => (key === 'cmp_0' ? null : `input:${key}`) });

    expect(graphOf(layout(), first).match(/overlay=/g)).toHaveLength(1);
    expect(warnings).toHaveLength(1);
  });

  it('reads a --video binding name as a media source', () => {
    const urls: string[] = [];
    const e = env({
      bindings: { before: '/tmp/before.webm' },
      input: recordUrls(urls),
    });

    graphOf(layout({ panes: [{ source: 'before' }, { source: 'b.webm' }] }), e);

    expect(urls[0]).toBe('/tmp/before.webm');
  });

  it('keeps hold lengths in whole frames at 25 fps and panes even for odd sizes', () => {
    const l = layout({ hold: { at: 1.3, for: 1 } });
    const timeline = comparisonTimeline(l, 25);
    const g = graphOf(
      l,
      env({
        fps: 25,
        sizes: [
          { w: 393, h: 851 },
          { w: 393, h: 851 },
        ],
      })
    );

    expect(timeline.holdStartFrame).toBe(33);
    expect(g).toContain('loop=loop=25:size=1:start=34,setpts=N/(25*TB)');

    for (const [, w, h] of g.matchAll(/scale=(\d+):(\d+):flags=lanczos/g)) {
      expect(Number(w) % 2).toBe(0);
      expect(Number(h) % 2).toBe(0);
    }
  });
});

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');

describe('comparison lowering, real render', () => {
  let dir = '';
  const run = (...args: string[]) => execFileSync(ffmpeg, ['-v', 'error', '-y', ...args]);
  const frames = (file: string) =>
    Number(
      execFileSync(
        'ffprobe',
        [
          '-v',
          'error',
          '-count_frames',
          '-select_streams',
          'v:0',
          '-show_entries',
          'stream=nb_read_frames',
          '-of',
          'csv=p=0',
          file,
        ],
        { encoding: 'utf8' }
      ).trim()
    );

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cmp-render-'));
    run('-f', 'lavfi', '-i', 'testsrc2=s=640x480:r=30:d=5', '-pix_fmt', 'yuv420p', join(dir, 'a b,c.mp4'));
    run('-f', 'lavfi', '-i', 'testsrc2=s=393x851:r=24:d=5', '-pix_fmt', 'yuv420p', join(dir, 'b.mp4'));
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it.each([30, 25])('renders %i fps panes in step for the timeline length (hold, slow motion, radius)', (fps) => {
    const files = [join(dir, 'a b,c.mp4'), join(dir, 'b.mp4')];
    const l = layout({
      duration: 2,
      hold: { at: 1.3, for: 0.5 },
      slowmo: { at: 0.4, span: 0.4, factor: 0.5 },
      panes: files.map((source) => ({ source, radius: 16 })),
    });
    const { total } = comparisonTimeline(l, fps);
    const frame = { w: 640, h: 360 };
    const sizes = [
      { w: 640, h: 480 },
      { w: 393, h: 851 },
    ];
    const [rect] = comparisonRects(l, frame, comparisonOrientation(l, sizes, frame));
    const plate = join(dir, 'plate.png');
    const text = graphOf(l, env({ fps, width: frame.w, height: frame.h, duration: total, sizes }));
    const out = join(dir, `out-${fps}.mp4`);

    // The engine generates the rounded plate at compile time; a plain white plate stands in for it here.
    run('-f', 'lavfi', '-i', `color=c=white:s=${rect.w}x${rect.h}:d=1`, '-frames:v', '1', plate);
    run(
      '-f',
      'lavfi',
      '-i',
      `color=c=0x202020:s=${frame.w}x${frame.h}:r=${fps}:d=${total}`,
      '-i',
      files[0],
      '-i',
      files[1],
      '-loop',
      '1',
      '-i',
      plate,
      '-loop',
      '1',
      '-i',
      plate,
      '-filter_complex',
      `[0:v]${text}`,
      '-pix_fmt',
      'yuv420p',
      '-t',
      String(total),
      out
    );

    expect(frames(out)).toBe(Math.round(total * fps));
  });

  // The section frame hides a short pane (eof_action=repeat, fixed base length), so each pane stream is
  // measured on its own: frame count, the frozen run, and that both panes freeze over the same frames.
  it.each([30, 25])(
    'keeps both pane streams the timeline length and frozen on source frame hold.at at %i fps',
    (fps) => {
      const files = [join(dir, 'a b,c.mp4'), join(dir, 'b.mp4')];
      const l = layout({
        duration: 2,
        hold: { at: 1.3, for: 0.5 },
        slowmo: { at: 0.4, span: 0.4, factor: 0.5 },
        panes: files.map((source) => ({ source, radius: 16 })),
      });
      const frame = { w: 640, h: 360 };
      const sizes = [
        { w: 640, h: 480 },
        { w: 393, h: 851 },
      ];
      const [rect] = comparisonRects(l, frame, comparisonOrientation(l, sizes, frame));
      const plate = join(dir, `plate-panes-${fps}.png`);

      run('-f', 'lavfi', '-i', `color=c=white:s=${rect.w}x${rect.h}:d=1`, '-frames:v', '1', plate);

      // Each pane chain rendered alone (the section frame would hide a short pane), as one md5 per frame.
      const paneHashes = (lowered: ComparisonLayout, tag: string): (string | undefined)[][] => {
        const { total } = comparisonTimeline(lowered, fps);
        const chains = chainsOf(lowered, env({ fps, width: frame.w, height: frame.h, duration: total, sizes })).filter(
          (chain) => !chain.includes('eof_action') && !chain.startsWith('null[')
        );
        const md5 = [0, 1].map((pane) => join(dir, `${tag}-${pane}-${fps}.md5`));
        const outputs = md5.flatMap((file, pane) => [
          '-map',
          `[cmp_p${pane}]`,
          '-t',
          String(total),
          '-pix_fmt',
          'rgba',
          '-f',
          'framemd5',
          file,
        ]);

        run(
          '-i',
          files[0],
          '-i',
          files[0],
          '-i',
          files[1],
          '-loop',
          '1',
          '-i',
          plate,
          '-loop',
          '1',
          '-i',
          plate,
          '-filter_complex',
          chains.join(';'),
          ...outputs
        );

        return md5.map((file) =>
          readFileSync(file, 'utf8')
            .split('\n')
            .filter((line) => line !== '' && !line.startsWith('#'))
            .map((line) => line.split(',').at(-1)?.trim())
        );
      };
      const { total, holdStartFrame, holdFrames } = comparisonTimeline(l, fps);
      const held = paneHashes(l, 'held');
      const live = paneHashes({ ...l, hold: undefined }, 'live');

      for (const [pane, stream] of held.entries()) {
        expect(stream).toHaveLength(Math.round(total * fps));
        // The frozen picture is the unheld stream's frame at holdStartFrame, held holdFrames + 1 frames.
        const frozen = stream.slice(holdStartFrame, holdStartFrame + holdFrames + 1);

        expect(new Set(frozen).size).toBe(1);
        expect(frozen[0]).toBe(live[pane][holdStartFrame]);
        expect(stream.slice(0, holdStartFrame)).toEqual(live[pane].slice(0, holdStartFrame));
        expect(stream[holdStartFrame + holdFrames + 1]).toBe(live[pane][holdStartFrame + 1]);
      }
    }
  );
});

describe('comparison probing, plumbed through the section compiler', () => {
  const section = {
    name: 'cmp',
    layout: layout({ panes: [{ source: 'before-desktop' }, { source: 'after-desktop' }] }),
  };

  function sugar(overrides: Partial<SugarContext> = {}, urls: string[] = []): SugarContext {
    return {
      duration: 4,
      scale: '1280:720',
      fps: 30,
      isVideo: false,
      masks: {
        available: true,
        input: (key, source) => {
          urls.push('url' in source ? source.url : '');

          return `input:${key}`;
        },
        color: (c) => c.replace('#', '0x'),
        warn: () => undefined,
        has: () => true,
      },
      ...overrides,
    };
  }

  it('fits the panes to the probed sizes and reads a pane named by a --video binding', () => {
    const urls: string[] = [];
    const filters = sectionLayoutFilters(
      section,
      sugar(
        {
          layout: {
            sizes: SIZES,
            bindings: { 'before-desktop': '/w/raw/before.webm', 'after-desktop': '/w/raw/after.webm' },
          },
        },
        urls
      )
    );
    const g = filters.map(render).join(';');

    expect(urls).toEqual(['/w/raw/before.webm', '/w/raw/after.webm']);
    expect(g).toContain('scale=592:444:flags=lanczos');
  });

  it('zooms from the probed size when no pane declares one', () => {
    const warnings: string[] = [];
    const focused = {
      name: 'cmp',
      layout: layout({
        panes: [{ source: '/w/a.webm' }, { source: '/w/b.webm' }],
        focus: { rect: [100, 100, 300, 200] },
      }),
    };
    const filters = sectionLayoutFilters(
      focused,
      sugar({
        layout: { sizes: SIZES },
        masks: { ...sugar().masks!, warn: (m) => warnings.push(m) },
      })
    );

    expect(filters.map(render).join(';')).toContain('zoompan=');
    expect(warnings.filter((w) => w.includes('comparison_focus_unavailable'))).toEqual([]);
  });
  it.each([
    ['drawtext', 'comparison_labels_unavailable', 'drawtext='],
    ['zoompan', 'comparison_focus_unavailable', 'zoompan='],
  ])('degrades when the build lacks %s, as the section compiler reports it', (filter, code, drawn) => {
    const warnings: string[] = [];
    const labelled = {
      name: 'cmp',
      layout: layout({
        panes: [
          { source: '/w/a.webm', label: 'BEFORE' },
          { source: '/w/b.webm', label: 'AFTER' },
        ],
        focus: { rect: [100, 100, 300, 200] },
      }),
    };
    const filters = sectionLayoutFilters(
      labelled,
      sugar({
        layout: { sizes: SIZES },
        masks: { ...sugar().masks!, warn: (m) => warnings.push(m), has: (name) => name !== filter },
      })
    );

    expect(filters.map(render).join(';')).not.toContain(drawn);
    expect(warnings.some((w) => w.includes(code))).toBe(true);
  });
});

describe('graphics on a comparison pane (space: source)', () => {
  const owner = {
    name: 'cmp',
    type: 'color_background',
    options: { duration: 4 },
    layout: layout(),
  } as unknown as Section;
  const context: SugarContext = {
    duration: 4,
    scale: '1280:720',
    fps: 30,
    isVideo: false,
    layout: { sizes: SIZES },
  };

  it('maps a source rect onto pane 1, clear of the pane edge', () => {
    const box = resolveFxTarget({ pane: 1, rect: [40, 600, 420, 120] }, { section: owner, ctx: context });

    // pane 1 sits at x 656, y 152 (592x444); the 1024x768 capture is fitted at 0.578.
    expect(box).toMatchObject({ x: 680, y: 500, w: 242, h: 68 });
  });

  it('clamps a rect that runs past the capture to the pane, 8px inside its edge', () => {
    const box = resolveFxTarget({ pane: 1, rect: [900, 700, 400, 400] }, { section: owner, ctx: context });

    expect(box && box.x + box.w).toBeLessThanOrEqual(656 + 592 - 8);
    expect(box && box.y + box.h).toBeLessThanOrEqual(152 + 444 - 8);
  });

  it('reads a canvas rect as frame pixels', () => {
    const box = resolveFxTarget(
      { pane: 0, rect: [100, 200, 300, 100], space: 'canvas' },
      { section: owner, ctx: context }
    );

    expect(box).toMatchObject({ x: 100, y: 200, w: 300, h: 100 });
  });

  it('accepts "pane:<i>" with a sibling frame rect as sugar for the same target', () => {
    const graphic = GraphicSchema.parse({ type: 'frame', target: 'pane:1', frame: [40, 600, 420, 120], clearance: 8 });
    const direct = GraphicSchema.parse({ type: 'frame', target: { pane: 1, rect: [40, 600, 420, 120] }, clearance: 8 });
    const lower = (g: unknown) =>
      lowerStroke({
        graphic: g,
        at: 0,
        seed: 1,
        index: 0,
        section: owner,
        ctx: { ...context, masks: strokeMasks() },
      } as never);

    expect(lower(graphic)).toEqual(lower(direct));
    expect(lower(direct)).not.toBeNull();
  });

  // The region the stroke occupies: the union of its drawbox segments (outer edge of the outline).
  function drawnRegion(rect: number[], clearance = 8, extra: Record<string, unknown> = {}, pane = 1) {
    const graphic = GraphicSchema.parse({
      type: 'frame',
      target: { pane, rect },
      clearance,
      ...extra,
      thickness: 4,
      contrast: 'none',
    });
    const filters =
      lowerStroke({
        graphic,
        at: 0,
        seed: 1,
        index: 0,
        section: owner,
        ctx: { ...context, masks: strokeMasks() },
      } as never) ?? [];
    const boxes = filters
      .filter((filter) => filter.type === 'drawbox')
      .map((filter) => {
        const v = filter.values as Record<string, string>;

        return { x: Number(v.x), y: Number(v.y), r: Number(v.x) + Number(v.w), b: Number(v.y) + Number(v.h) };
      });

    return {
      x: Math.min(...boxes.map((b) => b.x)),
      y: Math.min(...boxes.map((b) => b.y)),
      r: Math.max(...boxes.map((b) => b.r)),
      b: Math.max(...boxes.map((b) => b.b)),
    };
  }

  it('draws the brief example 8px outside the mapped rect, on even pixels', () => {
    // mapped 680..922 x 500..568 (even-snapped), plus the stroke clearance: x 672..930, y 492..576.
    expect(drawnRegion([40, 600, 420, 120])).toEqual({ x: 672, y: 492, r: 930, b: 576 });
  });

  it('keeps the stroke inside the pane at the capture top-left corner', () => {
    // rect at the capture origin: the mapped rect starts 8px inside the pane, the stroke's clearance
    // brings it back to the pane edge (656, 152) and no further.
    const region = drawnRegion([0, 0, 100, 50]);

    expect(region).toEqual({ x: 656, y: 152, r: 722, b: 188 });
  });

  it('puts the frame outer edge paneInset px from the pane edge, for a rect at the capture origin', () => {
    const edge = (extra: Record<string, unknown>, clearance = 8) => drawnRegion([0, 0, 100, 50], clearance, extra);

    // pane 1 starts at x 656, y 152; unset keeps the frame on the edge (rect 8px inside, minus the clearance).
    expect(edge({})).toMatchObject({ x: 656, y: 152 });
    expect(edge({ paneInset: 8 })).toMatchObject({ x: 664, y: 160 });
    expect(edge({ paneInset: 0 })).toMatchObject({ x: 656, y: 152 });
    expect(edge({ paneInset: -6 })).toMatchObject({ x: 650, y: 146 });
    // A clearance larger than the inset keeps the rect inside the pane, but the frame still runs past it by paneInset.
    expect(edge({ paneInset: -4 })).toMatchObject({ x: 652, y: 148 });
    expect(edge({ paneInset: 4 }, -8)).toMatchObject({ x: 660, y: 156 });
    expect(edge({ paneInset: -6 }, 16)).toMatchObject({ x: 650, y: 146 });
    expect(edge({ paneInset: -12 }, 4)).toMatchObject({ x: 644, y: 140 });
  });

  it('never lets a frame cross the middle of the gap between the panes', () => {
    // pane 0 ends at 624, pane 1 starts at 656: the gap middle is 640.
    expect(drawnRegion([0, 0, 100, 50], 8, { paneInset: -64 }).x).toBeGreaterThanOrEqual(640);
    expect(drawnRegion([900, 0, 124, 50], 8, { paneInset: -64 }, 0).r).toBeLessThanOrEqual(640);
  });

  it('holds a frame that runs past its pane at the middle of the gap, whatever the clearance (paneInset -4, clearance 8)', () => {
    // A 4 px gap: the middle is 2 px from the pane edge, so a frame 4 px past it must stop there. The inset the
    // mapper gets (paneInset + clearance) is +4: the clamp follows paneInset, not that sum.
    const narrow = layout({
      geometry: { gap: 4, padding: 32 },
      panes: [
        { source: 'a.webm', size: [606, 444] },
        { source: 'b.webm', size: [606, 444] },
      ],
    });
    const target = { pane: 1 as const, rect: [0, 0, 100, 50] as const, inset: 4, clearance: 8 };
    const mapped = mapCaptureRect(narrow, target, {
      width: 1280,
      height: 720,
      fps: 30,
      sizes: [
        { w: 606, h: 444 },
        { w: 606, h: 444 },
      ],
    } as never);
    const pane = comparisonRects(narrow, { w: 1280, h: 720 }, 'landscape')[1];

    // The frame's outer edge is the mapped edge less the clearance: at the gap middle (pane edge - 2, rounded up),
    // not the 4 px past the pane that paneInset alone would give.
    expect(mapped?.x).toBeDefined();
    expect((mapped?.x ?? 0) - 8).toBeGreaterThan(pane.x - 4);
    expect(mapped?.x).toBeDefined();
    expect((mapped?.x ?? 0) - 8).toBeLessThanOrEqual(pane.x - 1);
  });

  it('refuses paneInset without a pane rectangle to apply it to', () => {
    const bare = { type: 'frame', paneInset: -6 };

    expect(GraphicSchema.safeParse({ ...bare, target: 'pane:1' }).success).toBe(false);
    expect(GraphicSchema.safeParse({ ...bare, target: 'text:0' }).success).toBe(false);
    expect(GraphicSchema.safeParse(bare).success).toBe(false);
    expect(GraphicSchema.safeParse({ ...bare, target: 'pane:1', frame: [0, 0, 10, 10] }).success).toBe(true);
    expect(GraphicSchema.safeParse({ ...bare, target: { pane: 1, rect: [0, 0, 10, 10] } }).success).toBe(true);
  });

  it('accepts paneInset on the sugar form and refuses one out of range', () => {
    const sugar = { type: 'frame', target: 'pane:1', frame: [0, 0, 100, 50], clearance: 0 };

    expect(GraphicSchema.safeParse({ ...sugar, paneInset: -6 }).success).toBe(true);
    expect(GraphicSchema.safeParse({ ...sugar, paneInset: -65 }).success).toBe(false);
    expect(GraphicSchema.safeParse({ ...sugar, paneInset: 65 }).success).toBe(false);
  });

  it('never draws a frame outside the video, however far the inset reaches', () => {
    const region = drawnRegion([0, 0, 1024, 768], 0, { paneInset: -64 }, 0);

    expect(region.x).toBeGreaterThanOrEqual(0);
    expect(region.y).toBeGreaterThanOrEqual(0);
    expect(region.r).toBeLessThanOrEqual(1280);
    expect(region.b).toBeLessThanOrEqual(720);
  });

  it('keeps the stroke inside the pane at the capture bottom-right corner', () => {
    const region = drawnRegion([900, 700, 400, 400]);

    expect(region.r).toBeLessThanOrEqual(656 + 592);
    expect(region.b).toBeLessThanOrEqual(152 + 444);
  });

  it('moves with the focus zoom: the rect is mapped through the zoomed view', () => {
    const zoomed = {
      ...owner,
      layout: layout({ hold: { at: 1, for: 1 }, focus: { rect: [40, 600, 420, 120] } }),
    } as unknown as Section;
    const still = resolveFxTarget({ pane: 1, rect: [40, 600, 420, 120] }, { section: owner, ctx: context });
    const box = resolveFxTarget({ pane: 1, rect: [40, 600, 420, 120] }, { section: zoomed, ctx: context });

    expect(box).not.toBeNull();
    expect(box!.w).toBeGreaterThan(still!.w);
  });
});

function strokeMasks(): NonNullable<SugarContext['masks']> {
  return {
    available: true,
    input: (key) => `input:${key}`,
    color: (c) => c,
    warn: () => undefined,
    has: () => true,
  };
}

describe('comparison labels with global.fonts', () => {
  function labelFonts(l: ComparisonLayout, e: LayoutEnv): unknown[] {
    return comparisonGraph(l, e)
      .flatMap((chain) => chain.filters)
      .filter((filter) => filter.type === 'drawtext')
      .map((filter) => (filter.values as Record<string, unknown>).fontfile);
  }
  const panes = [
    { source: 'a.webm', label: 'Avant' },
    { source: 'b.webm', label: 'Après' },
  ];
  const fonts = [
    { family: 'Brand', weight: 400, style: 'normal' as const, file: 'template-aaaa.ttf' },
    { family: 'Rubik', weight: 400, style: 'normal' as const, file: 'template-bbbb.ttf' },
  ];

  it('draws a label with a declared family', () => {
    const l = layout({ panes, labels: { font: { family: 'Brand', weight: 400 } } });

    expect(labelFonts(l, env({ fonts }))).toEqual(['template-aaaa.ttf', 'template-aaaa.ttf']);
  });

  it('lets a declared family win over a registry id of the same name', () => {
    expect(labelFonts(layout({ panes, labels: { font: 'rubik' } }), env({ fonts }))).toEqual([
      'template-bbbb.ttf',
      'template-bbbb.ttf',
    ]);
  });

  it('keeps the registry face for a template without global.fonts', () => {
    expect(labelFonts(layout({ panes, labels: { font: 'rubik' } }), env())).toEqual(['Rubik.ttf', 'Rubik.ttf']);
    expect(labelFonts(layout({ panes }), env())).toEqual(['Rubik.ttf', 'Rubik.ttf']);
  });

  it('finds a bundled face by its family name too, as the html layers do', () => {
    expect(labelFonts(layout({ panes, labels: { font: 'Oswald' } }), env())).toEqual(['Oswald.ttf', 'Oswald.ttf']);
    expect(labelFonts(layout({ panes, labels: { font: 'Roboto Mono' } }), env())).toEqual([
      'RobotoMono.ttf',
      'RobotoMono.ttf',
    ]);
  });
});
