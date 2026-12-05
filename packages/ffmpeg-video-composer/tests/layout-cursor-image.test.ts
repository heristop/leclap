import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { comparisonGraph } from '@/editor/presets/layout-comparison';
import { parseCursorSpriteUrl } from '@/editor/presets/cursor-sprite';
import { CURSOR_IMAGE_MAX, imageGrid, type CursorImage } from '@/editor/presets/layout-cursor-image';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { ComparisonLayoutSchema } from '@/schemas/layout.schemas';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';

// #260: a project's own cursor image. The host loads it (ProjectConfig.cursorImages, by the string the template
// wrote) and the engine draws it on the same grid as the built-in sprites: quarter-pixel placement, the press about
// the hotspot, the built-in shadow from its alpha.

const FRAME = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const SIZE = { w: 1024, h: 768 };
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    { t: 0.2, x: 100, y: 100, type: 'move' },
    { t: 1, x: 500, y: 300, type: 'move' },
    { t: 1.6, x: 500, y: 300, type: 'down' },
    { t: 1.7, x: 500, y: 300, type: 'up' },
  ],
};
const PEN = { path: '/project/cursors/pen.png', width: 64, height: 64, type: 'png' as const };
const SKIN = { image: 'cursors/pen.png', hotspot: [6, 58] };

function layout(cursor: Record<string, unknown>) {
  return WalkthroughLayoutSchema.parse({ type: 'walkthrough', source: 'capture.webm', geometry: GEOMETRY, cursor });
}

function env(overrides: Partial<LayoutEnv> = {}): LayoutEnv & { inputs: Map<string, unknown> } {
  const inputs = new Map<string, unknown>();

  return {
    width: FRAME.w,
    height: FRAME.h,
    fps: 30,
    duration: 4,
    self: 'walkthrough',
    sections: [],
    sizes: [SIZE],
    images: { 'cursors/pen.png': PEN },
    input: (key, source) => {
      inputs.set(key, source);

      return `input:${key}`;
    },
    color: (c) => c,
    inputs,
    ...overrides,
  };
}

const filters = (chains: FilterGraphChain[]) => chains.flatMap((chain) => chain.filters);
const chainTo = (chains: FilterGraphChain[], label: string) =>
  chains.find((chain) => chain.outputs?.includes(label)) as FilterGraphChain;

// Where the hotspot shows at `t`: the overlay's whole pixel, less the cells the crop took off the sprite, at the
// window's scale on the canvas (the press scale included), plus the hotspot in the sprite.
function shownAt(chains: FilterGraphChain[], t: number, grid: ReturnType<typeof imageGrid>) {
  const leg = chainTo(chains, 'wlk_cur');
  const crop = String(leg.filters.find((f) => f.type === 'crop')?.value);
  const [, cw, ch, cx, cy] = /^w=(\d+):h=(\d+):x='([^']*)':y='([^']*)'$/.exec(crop) as RegExpExecArray;
  const scale = String(leg.filters.find((f) => f.type === 'scale' && String(f.value).includes('area'))?.value);
  const sized = /^(\d+):(\d+):/.exec(scale);
  const [ew, eh] = sized ? [sized[1], sized[2]] : (/^w='([^']*)':h='([^']*)'/.exec(scale) as RegExpExecArray).slice(1);
  const chain = chains.find((c) => c.inputs?.[1] === 'wlk_cur') as FilterGraphChain;
  const [, ox, oy] = /^x='([^']*)':y='([^']*)'/.exec(String(chain.filters[0].value)) as RegExpExecArray;
  const value = (expr: string) => evaluateExpr(expr, { t }) as number;
  const [dx, dy] = [value(ew) / Number(cw), value(eh) / Number(ch)];
  const [hx, hy] = [(grid.hx * grid.win.w) / grid.rest.w, (grid.hy * grid.win.h) / grid.rest.h];

  return { x: value(ox) + (hx - value(cx)) * dx, y: value(oy) + (hy - value(cy)) * dy };
}

describe('cursor image skin', () => {
  it('takes { image, hotspot } as a skin, and refuses an SVG, a negative hotspot or another key', () => {
    expect(layout({ track: TRACK, skin: SKIN }).cursor?.skin).toEqual(SKIN);
    for (const skin of [
      { ...SKIN, image: 'cursors/pen.svg' },
      { ...SKIN, image: 'data:image/svg+xml;base64,AAAA' },
      { ...SKIN, hotspot: [-1, 0] },
      { ...SKIN, size: 2 },
      { hotspot: [0, 0] },
    ]) {
      expect(() => layout({ track: TRACK, skin })).toThrow();
    }
  });

  it('reads the image the host loaded as one plain input, and draws it through the grid window', () => {
    const e = env();
    const chains = walkthroughGraph(layout({ track: TRACK, skin: SKIN }), e);

    expect(e.inputs.get('wlk_cursor')).toEqual({ url: PEN.path, still: false, image: 'png' });
    // The image becomes the sprite once (scaled, laid in its margin, over its shadow), then repeats.
    const sprite = chainTo(chains, 'wlk_skin');
    expect(sprite.filters.map((f) => f.type)).toEqual(['overlay', 'loop']);
    expect(chainTo(chains, 'wlk_skin_b').inputs).toEqual(['input:wlk_cursor']);
    expect(filters(chains).map((f) => f.type)).toEqual(expect.arrayContaining(['gblur', 'pad', 'colorchannelmixer']));
    expect(chainTo(chains, 'wlk_cur').inputs).toEqual(['wlk_skin']);
    expect(JSON.stringify(chains)).not.toContain('cursor:skin=arrow,');
  });

  it('puts the hotspot of the image on the mapped track, at rest and after the glide', () => {
    const e = env();
    const l = layout({ track: TRACK, skin: SKIN, idle: false });
    const chains = walkthroughGraph(l, e);
    const fit = walkthroughPlace(l, e).fit as NonNullable<ReturnType<typeof walkthroughPlace>['fit']>;
    const height = Math.min(192, Math.max(18, 28 * fit.scale));
    const grid = imageGrid(PEN, [6, 58], height, true);

    for (const [t, x, y] of [
      [0.1, 100, 100],
      [1.6, 500, 300],
    ] as const) {
      const at = shownAt(chains, t, grid);

      expect(at.x).toBeCloseTo(fit.x + x * fit.scale, 0);
      expect(at.y).toBeCloseTo(fit.y + y * fit.scale, 0);
    }
  });

  it('presses the image about its hotspot', () => {
    const chains = walkthroughGraph(layout({ track: TRACK, skin: SKIN }), env());
    const leg = chainTo(chains, 'wlk_cur');

    expect(leg.filters.some((f) => f.type === 'scale' && String(f.value).includes('eval=frame'))).toBe(true);
  });

  it('draws no shadow with shadow false', () => {
    const chains = walkthroughGraph(layout({ track: TRACK, skin: SKIN, shadow: false }), env());
    const sprite = chainTo(chains, 'wlk_skin');

    expect(sprite.inputs).toEqual(['input:wlk_cursor']);
    expect(sprite.filters.map((f) => f.type)).toEqual(['format', 'scale', 'pad', 'loop']);
    expect(filters(chains).some((f) => f.type === 'gblur')).toBe(false);
  });

  it('fits the longer side in the cursor height, keeps the aspect, and bounds the sprite at the worst case', () => {
    const wide = imageGrid({ path: 'x', width: 512, height: 128, type: 'png' }, [0, 0], 40, true);

    expect(wide.body.w / wide.body.h).toBeCloseTo(4, 1);
    expect(wide.body.w).toBe(160);

    for (const [width, height] of [
      [CURSOR_IMAGE_MAX, CURSOR_IMAGE_MAX],
      [CURSOR_IMAGE_MAX, 1],
      [1, CURSOR_IMAGE_MAX],
    ]) {
      // The tallest cursor under the zoom's 2x canvas: drawn at the cap, the window scaled up.
      const grid = imageGrid({ path: 'x', width, height, type: 'png' }, [width, height], 384, true);

      // About the built-in arrow's own worst case (768 px of body, its shadow and its clear cells).
      expect(Math.max(grid.layout.w, grid.layout.h)).toBeLessThanOrEqual(1100);
      expect(grid.layout.w % 8).toBe(0);
      expect(grid.layout.h % 8).toBe(0);
      expect(Math.max(grid.rest.w, grid.rest.h)).toBeLessThanOrEqual(600);
    }
  });

  it('draws the arrow, with an advisory, when the host loaded no such image or one too large', () => {
    const unusable: Array<Record<string, CursorImage>> = [
      {},
      { 'cursors/pen.png': { ...PEN, width: CURSOR_IMAGE_MAX + 1 } },
      // The type pins FFmpeg's decoder: an image without a known one is never read.
      { 'cursors/pen.png': { ...PEN, type: 'svg' as unknown as 'png' } },
      { 'cursors/pen.png': { path: PEN.path, width: 64, height: 64 } as CursorImage },
    ];

    for (const images of unusable) {
      const warn = vi.fn();
      const e = env({ images, warn });

      walkthroughGraph(layout({ track: TRACK, skin: SKIN }), e);

      expect(parseCursorSpriteUrl((e.inputs.get('wlk_cursor') as { url: string }).url)?.skin).toBe('arrow');
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_skin_unavailable\] walkthrough pane/));
    }
  });

  it('clamps a hotspot outside the image, with an advisory', () => {
    const warn = vi.fn();

    walkthroughGraph(layout({ track: TRACK, skin: { ...SKIN, hotspot: [80, 10] } }), env({ warn }));

    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_skin_hotspot_outside\].*\[80, 10\].*64x64/));
  });

  it('keeps the built-in hand and I-beam when the page cursor switches, and the image for the rest', () => {
    const track = {
      ...TRACK,
      events: [{ ...TRACK.events[0], kind: 'arrow' }, { ...TRACK.events[1], kind: 'hand' }, ...TRACK.events.slice(2)],
    };
    const e = env();

    walkthroughGraph(layout({ track, skin: SKIN, follow: 'page' }), e);

    expect(e.inputs.get('wlk_cursor')).toEqual({ url: PEN.path, still: false, image: 'png' });
    expect(parseCursorSpriteUrl((e.inputs.get('wlk_cursor1') as { url: string }).url)?.skin).toBe('hand');
  });

  it('draws the image on a comparison pane too', () => {
    const e = env({ sizes: [SIZE, SIZE], duration: 4 });
    const pane = (source: string) => ({ source, cursor: { track: TRACK, skin: SKIN } });
    const comparison = ComparisonLayoutSchema.parse({
      type: 'comparison',
      duration: 4,
      panes: [pane('before.webm'), pane('after.webm')],
    });

    comparisonGraph(comparison, e);

    expect(e.inputs.get('cmp_k0_cursor')).toEqual({ url: PEN.path, still: false, image: 'png' });
    expect(e.inputs.get('cmp_k1_cursor')).toEqual({ url: PEN.path, still: false, image: 'png' });
  });

  it('draws the arrow, with an advisory, on a build without the filters the image sprite needs', () => {
    for (const filter of ['gblur', 'pad', 'split', 'colorchannelmixer']) {
      const warn = vi.fn();
      const e = env({ warn, missing: new Set([filter]) });
      const chains = walkthroughGraph(layout({ track: TRACK, skin: SKIN }), e);

      expect(parseCursorSpriteUrl((e.inputs.get('wlk_cursor') as { url: string }).url)?.skin).toBe('arrow');
      expect(chainTo(chains, 'wlk_cur')).toBeDefined();
      expect(warn).toHaveBeenCalledWith(
        expect.stringMatching(
          new RegExp(`^\\[cursor_skin_unavailable\\] walkthrough pane: this FFmpeg build has no ${filter}`)
        )
      );
    }
  });

  it('trails ghosts of the image sprite with motionBlur, the sprite made once', () => {
    const flick = {
      version: 1,
      size: [1024, 768],
      events: [
        { t: 0.5, x: 100, y: 400, type: 'move' },
        { t: 0.7, x: 900, y: 400, type: 'move' },
        { t: 3, x: 900, y: 400, type: 'move' },
      ],
    };
    const e = env();
    const chains = walkthroughGraph(
      layout({ track: flick, skin: SKIN, smoothing: 'off', idle: false, motionBlur: true }),
      e
    );
    const produced = new Set(chains.flatMap((chain) => chain.outputs ?? []));
    const consumed = chains.flatMap((chain) => chain.inputs ?? []);

    expect([...e.inputs.keys()].filter((key) => key.startsWith('wlk_cursor'))).toEqual(['wlk_cursor']);
    expect(chains.filter((chain) => chain.inputs?.includes('input:wlk_cursor'))).toHaveLength(1);
    expect(chains.filter((chain) => chain.inputs?.[1]?.startsWith('wlk_ga'))).toHaveLength(3);
    expect(chainTo(chains, 'wlk_cur').inputs).toEqual(['wlk_skin']);
    // Every label a chain reads is made by another chain, or is an input: the ghosts read the finished sprite.
    for (const label of consumed) {
      expect(label.startsWith('input:') || label === 'walkthrough' || produced.has(label)).toBe(true);
    }
  });

  it('draws the image on a slowed comparison pane, planned on the capture clock and retimed with it', () => {
    const e = env({ sizes: [SIZE, SIZE], duration: 4 });
    const pane = (source: string) => ({ source, cursor: { track: TRACK, skin: SKIN } });
    const comparison = ComparisonLayoutSchema.parse({
      type: 'comparison',
      duration: 4,
      slowmo: { at: 1, span: 1, factor: 0.5 },
      panes: [pane('before.webm'), pane('after.webm')],
    });
    const chains = comparisonGraph(comparison, e);

    expect([...e.inputs.entries()].filter(([key]) => key.endsWith('_cursor'))).toEqual(
      expect.arrayContaining([['cmp_k0_cursor', { url: PEN.path, still: false, image: 'png' }]])
    );
    expect(chains.some((chain) => chain.inputs?.includes('input:cmp_k0_cursor'))).toBe(true);
  });
});
