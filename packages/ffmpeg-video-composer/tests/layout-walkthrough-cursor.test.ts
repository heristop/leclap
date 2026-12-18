import { describe, expect, it, vi } from 'vitest';
import type { FilterGraphChain } from '@/core/types';
import type { LayoutEnv } from '@/editor/presets/layout-env';
import { walkthroughGraph } from '@/editor/presets/layout-walkthrough';
import { cursorSpriteLayout, parseCursorSpriteUrl } from '@/editor/presets/cursor-sprite';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';
import { evaluateExpr } from '@/services/geometry/drawtext-expr';
import { generatedImage } from '@/editor/presets/generated-images';
import { linearExpr } from '@/editor/presets/layout-cursor-subpixel';

// The walkthrough cursor: drawn on the pane picture (so a later zoom of the pane carries it), under the step focus,
// from a recorded track mapped through the pane fit. A press scales the sprite about its hotspot and a ripple ring
// grows at the hotspot; an idle cursor fades out.

const FRAME = { w: 1280, h: 720 };
const GEOMETRY = { padding: 32, top: 152, bottom: 124, letterbox: '#0c0d11' };
const SIZE = { w: 1024, h: 768 };
const move = (t: number, x: number, y: number) => ({ t, x, y, type: 'move' });
const KINDS = ['arrow', 'hand', 'ibeam'] as const;
const TRACK = {
  version: 1,
  size: [1024, 768],
  events: [
    move(0.2, 100, 100),
    move(1, 500, 300),
    { t: 1.6, x: 500, y: 300, type: 'down' },
    { t: 1.7, x: 500, y: 300, type: 'up' },
  ],
};

function layout(cursor: Record<string, unknown> | undefined, overrides: Record<string, unknown> = {}) {
  return WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.webm',
    geometry: GEOMETRY,
    ...(cursor && { cursor }),
    ...overrides,
  });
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
// Every label `label` is computed from, through the chains' wiring.
function upstream(chains: FilterGraphChain[], label: string): string[] {
  const seen = new Set<string>();
  const queue = [label];

  while (queue.length > 0) {
    const next = queue.shift() as string;
    const chain = chains.find((c) => c.outputs?.includes(next));

    for (const input of chain?.inputs ?? []) {
      if (seen.has(input)) continue;
      seen.add(input);
      queue.push(input);
    }
  }

  return [...seen];
}
const typesOf = (chains: FilterGraphChain[]) => new Set(filters(chains).map((f) => f.type));

function cursorOverlay(chains: FilterGraphChain[]): { x: string; y: string } {
  const chain = chains.find((c) => c.inputs?.includes('wlk_cur')) as FilterGraphChain;
  const value = String(chain.filters.find((f) => f.type === 'overlay')?.value);
  const [, x, y] = /^x='([^']*)':y='([^']*)'/.exec(value) as RegExpExecArray;

  return { x, y };
}

function spriteOf(e: ReturnType<typeof env>) {
  const source = e.inputs.get('wlk_cursor') as { url: string; still: boolean; hold: boolean };

  return { source, spec: parseCursorSpriteUrl(source.url) };
}

// Where the hotspot shows at `t`: the overlay's whole pixel, less the cells the crop took off the gridded sprite,
// at the window's scale on the canvas (the press scale included), plus the hotspot in the sprite.
function shownAt(chains: FilterGraphChain[], e: ReturnType<typeof env>, t: number, tag = '') {
  const leg = chains.find((c) => c.outputs?.[0] === `wlk_cur${tag}`) as FilterGraphChain;
  const crop = String(leg.filters.find((f) => f.type === 'crop')?.value);
  const [, cw, ch, cx, cy] = /^w=(\d+):h=(\d+):x='([^']*)':y='([^']*)'$/.exec(crop) as RegExpExecArray;
  const scale = String(leg.filters.find((f) => f.type === 'scale')?.value);
  const sized = /^(\d+):(\d+):/.exec(scale);
  const [ew, eh] = sized ? [sized[1], sized[2]] : (/^w='([^']*)':h='([^']*)'/.exec(scale) as RegExpExecArray).slice(1);
  const chain = chains.find((c) => c.inputs?.[1] === `wlk_cur${tag}`) as FilterGraphChain;
  const [, ox, oy] = /^x='([^']*)':y='([^']*)'/.exec(String(chain.filters[0].value)) as RegExpExecArray;
  const spec = parseCursorSpriteUrl((e.inputs.get(`wlk_cursor${tag}`) as { url: string }).url);
  const sprite = cursorSpriteLayout(spec as NonNullable<typeof spec>);
  const value = (expr: string) => evaluateExpr(expr, { t }) as number;
  const [dx, dy] = [value(ew) / Number(cw), value(eh) / Number(ch)];

  return { x: value(ox) + (sprite.hx - value(cx)) * dx, y: value(oy) + (sprite.hy - value(cy)) * dy };
}

describe('walkthrough cursor', () => {
  it('leaves the graph byte-identical without a cursor', () => {
    const e = env();

    expect(walkthroughGraph(layout(undefined), e)).toEqual(walkthroughGraph(layout(undefined), env()));
    expect(JSON.stringify(walkthroughGraph(layout(undefined), e))).not.toMatch(/cursor|wlk_cur/);
  });

  it('draws a compile-time sprite on the pane picture, before the pane is laid on the frame', () => {
    const e = env();
    const chains = walkthroughGraph(layout({ track: TRACK }), e);
    const { source, spec } = spriteOf(e);
    const last = chains.at(-1) as FilterGraphChain;

    expect(source).toMatchObject({ still: true, hold: true });
    expect(spec).toMatchObject({ skin: 'arrow', color: '111111', outline: 'ffffff', shadow: true });
    // The pane picture the frame overlay reads is the one the cursor was drawn on.
    expect(last.inputs).toEqual(['wlk_c', 'wlk_p']);
    expect(chains.find((c) => c.outputs?.includes('wlk_p'))?.inputs).toContain('wlk_cur');
  });

  it('places the hotspot on the mapped track position, at rest and after the glide', () => {
    const e = env();
    const l = layout({ track: TRACK, idle: false });
    const chains = walkthroughGraph(l, e);
    const fit = walkthroughPlace(l, e).fit as NonNullable<ReturnType<typeof walkthroughPlace>['fit']>;
    const at = (t: number) => shownAt(chains, e, t);

    expect(at(0.1).x).toBeCloseTo(fit.x + 100 * fit.scale, 0);
    expect(at(0.1).y).toBeCloseTo(fit.y + 100 * fit.scale, 0);
    expect(at(1.6).x).toBeCloseTo(fit.x + 500 * fit.scale, 0);
    expect(at(1.6).y).toBeCloseTo(fit.y + 300 * fit.scale, 0);
    // Half way through the glide it is between the two, not snapped to either end.
    expect(at(1.1).x).toBeGreaterThan(fit.x + 110 * fit.scale);
    expect(at(1.1).x).toBeLessThan(fit.x + 490 * fit.scale);
  });

  it('shifts the track by the trim and the offset', () => {
    const e = env();
    const { x } = cursorOverlay(walkthroughGraph(layout({ track: TRACK, offset: -0.2, idle: false }), e));
    const shifted = cursorOverlay(
      walkthroughGraph(layout({ track: TRACK, idle: false }, { trim: { from: 0.2 } }), env())
    ).x;

    for (const t of [0.5, 1, 1.3, 2]) {
      expect(evaluateExpr(x, { t, w: 0 })).toBeCloseTo(evaluateExpr(shifted, { t, w: 0 }) as number, 6);
    }
  });

  it('presses the sprite about its hotspot, and draws one ripple ring per click', () => {
    const e = env();
    const chains = walkthroughGraph(layout({ track: TRACK }), e);
    const scale = filters(chains).find((f) => f.type === 'scale' && String(f.value).includes('eval=frame'));
    const { x } = cursorOverlay(chains);

    expect(scale).toBeDefined();
    // The hotspot offset scales with the press, so the hotspot stays put.
    expect(x).toContain('*(1-0.15*min(1,');
    expect([...e.inputs.keys()]).toContain('wlk_ring');
    expect(chains.filter((c) => c.inputs?.some((label) => label.startsWith('wlk_rg')))).toHaveLength(1);
  });

  it('skips the press and the ripple when switched off', () => {
    const e = env();
    const chains = walkthroughGraph(layout({ track: TRACK, click: { effect: 'none', pressScale: 1 } }), e);

    expect(filters(chains).some((f) => f.type === 'scale' && String(f.value).includes('eval=frame'))).toBe(false);
    expect([...e.inputs.keys()]).not.toContain('wlk_ring');
  });

  it('fades the cursor in before its first move and out once idle, and keeps it on with idle false', () => {
    const fading = filters(walkthroughGraph(layout({ track: TRACK }), env()));
    const steady = filters(walkthroughGraph(layout({ track: TRACK, idle: false }), env()));
    const mixers = (list: typeof fading) => list.filter((f) => f.type === 'colorchannelmixer');

    expect(mixers(fading).length).toBeGreaterThan(mixers(steady).length);
    expect(mixers(steady).length).toBeGreaterThan(0);
  });

  it('reads a track the host loaded, by its name', () => {
    const e = env({ tracks: { 'raw/desktop-after.cursor.json': TRACK as never } });

    expect(walkthroughGraph(layout({ track: 'raw/desktop-after.cursor.json' }), e)).toEqual(
      walkthroughGraph(layout({ track: TRACK }), env())
    );
  });

  it('draws the plain capture, with an advisory, when the host loaded no such track or cannot probe the capture', () => {
    const warn = vi.fn();
    const plain = walkthroughGraph(layout(undefined), env());

    expect(walkthroughGraph(layout({ track: 'missing.json' }), env({ warn }))).toEqual(plain);
    expect(warn).toHaveBeenLastCalledWith(expect.stringMatching(/^\[cursor_unavailable\].*missing\.json/));
    expect(walkthroughGraph(layout({ track: TRACK }), env({ warn, sizes: [null] }))).toEqual(
      walkthroughGraph(layout(undefined), env({ sizes: [null] }))
    );
    expect(warn).toHaveBeenLastCalledWith(expect.stringMatching(/^\[cursor_unavailable\].*size/));
  });

  it('refuses a track recorded at another size than the capture', () => {
    expect(() => walkthroughGraph(layout({ track: { ...TRACK, size: [800, 600] } }), env())).toThrow(
      /cursor_track_size_mismatch.*800x600.*1024x768/
    );
  });

  it('clamps a point outside the capture, and skips a track with nothing in the clip, each with a warning', () => {
    const warn = vi.fn();
    const outside = { ...TRACK, events: [move(0.2, -40, 100), move(1, 2000, 300)] };

    walkthroughGraph(layout({ track: outside }), env({ warn }));
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_point_outside_capture\].*2 points/));

    const late = { ...TRACK, events: [move(9, 10, 10)] };

    expect(walkthroughGraph(layout({ track: late }), env({ warn }))).toEqual(
      walkthroughGraph(layout(undefined), env())
    );
    expect(warn).toHaveBeenLastCalledWith(expect.stringMatching(/^\[cursor_track_empty_in_clip\]/));
  });

  it('uses on-device filters only', () => {
    const chains = walkthroughGraph(
      layout({ track: TRACK }, { focus: { style: 'spotlight', steps: [{ at: 0, rect: { x: 1, y: 1, w: 9, h: 9 } }] } }),
      env()
    );

    for (const type of typesOf(chains)) {
      expect([
        'null',
        'trim',
        'setpts',
        'fps',
        'scale',
        'setsar',
        'pad',
        'overlay',
        'crop',
        'format',
        'colorchannelmixer',
        'fade',
        'split',
        'drawbox',
      ]).toContain(type);
    }
  });

  describe('fix round 1', () => {
    function clicks(count: number, every = 0.05) {
      const events: unknown[] = [move(0.1, 10, 10)];

      for (let i = 0; i < count; i++) {
        const t = 0.2 + i * every;
        events.push(
          { t, x: 20 + (i % 50) * 10, y: 300, type: 'down' },
          { t: t + every / 2, x: 20 + (i % 50) * 10, y: 300, type: 'up' }
        );
      }

      return { version: 1, size: [1024, 768], events };
    }

    it('caps the presses it draws, with an advisory, and returns fast on a track full of clicks', () => {
      for (const count of [60, 1000]) {
        const warn = vi.fn();
        const e = env({ warn, duration: count === 60 ? 4 : 60 });
        const started = performance.now();
        const chains = walkthroughGraph(layout({ track: clicks(count, 0.05) }), e);
        const scale = filters(chains).find(
          (f) =>
            f.type === 'scale' &&
            String(f.value).includes('eval=frame') &&
            chains.some((c) => c.outputs?.includes('wlk_cur') && c.filters.some((g) => g === f))
        );

        expect(performance.now() - started).toBeLessThan(4000);
        expect(chains.filter((c) => c.inputs?.some((label) => label.startsWith('wlk_rg')))).toHaveLength(24);
        expect((String(scale?.value).match(/clip\(\(t-/g) ?? []).length).toBeLessThanOrEqual(2 * 24 * 2);
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_presses_capped\].*first 24/));
      }
    });

    it('renders any in-range size: the sprites stay within what the generator produces', () => {
      const cases: Array<[number, Partial<LayoutEnv>]> = [
        [4, {}],
        [2, { width: 720, height: 1280, sizes: [{ w: 390, h: 844 }] }],
      ];

      for (const [size, overrides] of cases) {
        const e = env(overrides);
        const track = { ...TRACK, size: [overrides.sizes?.[0]?.w ?? 1024, overrides.sizes?.[0]?.h ?? 768] };

        walkthroughGraph(layout({ track, size }, { geometry: { padding: 0 } }), e);

        for (const source of e.inputs.values()) {
          const url = (source as { url?: string }).url;

          if (url?.startsWith('cursor:')) expect(generatedImage(url)?.produce().length ?? 0, url).toBeGreaterThan(0);
        }
      }
    });

    it('reads a host track by its own name only, never an inherited property', () => {
      const warn = vi.fn();

      expect(() => walkthroughGraph(layout({ track: 'constructor' }), env({ warn, tracks: {} }))).not.toThrow();
      expect(warn).toHaveBeenLastCalledWith(expect.stringMatching(/^\[cursor_unavailable\]/));
    });

    it('starts the ripple at the release, when the page reacts, lighter than the cursor', () => {
      const e = env();
      const chains = walkthroughGraph(layout({ track: TRACK }), e);
      const leg = chains.find((c) => c.outputs?.includes('wlk_rg0')) as FilterGraphChain;
      const fadeIn = leg.filters.find((f) => f.type === 'fade' && String(f.value).startsWith('t=in'));
      const prep = chains.find((c) => c.outputs?.includes('wlk_rs0')) as FilterGraphChain;
      const peak = Number(
        /aa=([0-9.]+)/.exec(String(prep.filters.find((f) => f.type === 'colorchannelmixer')?.value))?.[1]
      );

      expect(String(fadeIn?.value)).toContain('st=1.7:');
      expect(peak).toBeLessThanOrEqual(0.7);
    });

    it('places the cursor window on whole pixels of a full-chroma picture', () => {
      const chains = walkthroughGraph(layout({ track: TRACK, idle: false }), env());
      const overlay = chains.find((c) => c.inputs?.includes('wlk_cur'))?.filters.find((f) => f.type === 'overlay');

      expect(chains.find((c) => c.outputs?.includes('wlk_o'))?.filters).toEqual([{ type: 'format', value: 'yuv444p' }]);
      // On the whole pixel right of (below) the corner: the crop shifts the sprite back by quarter pixels.
      expect(String(overlay?.value)).toMatch(/^x='floor\(.*\)\+1':y='floor\(.*\)\+1'.*format=yuv444/);
    });
  });

  describe('fix round 2', () => {
    it('fades a sparse track out and in for at most 24 idle cycles, then keeps it on, fast and small', () => {
      const events = Array.from({ length: 5000 }, (_, i) => move(i * 2, (i * 37) % 1024, 300));
      const warn = vi.fn();
      const started = performance.now();
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events } }),
        env({ warn, duration: 10_000, fps: 30 })
      );
      const leg = chains.find((c) => c.outputs?.includes('wlk_cur')) as FilterGraphChain;
      const opacity = leg.filters.filter((f) => f.type === 'colorchannelmixer');

      expect(performance.now() - started).toBeLessThan(4000);
      expect(opacity.map((f) => String(f.value)).join(',').length).toBeLessThan(64 * 1024);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_idle_capped\].*first 24/));
    });

    it('grows a drag ripple from where the button came up, under the cursor', () => {
      const drag = {
        version: 1,
        size: [1024, 768],
        events: [
          move(0.2, 100, 100),
          { t: 1, x: 100, y: 100, type: 'down' },
          move(1.3, 400, 100),
          { t: 1.6, x: 600, y: 100, type: 'up' },
        ],
      };
      const e = env();
      const chains = walkthroughGraph(layout({ track: drag }), e);
      const fit = walkthroughPlace(layout({ track: drag }), e).fit as NonNullable<
        ReturnType<typeof walkthroughPlace>['fit']
      >;
      const overlay = String(chains.find((c) => c.outputs?.includes('wlk_ro0'))?.filters[0].value);
      const x = Number(/^x='floor\(([-0-9.]+)-w\/2/.exec(overlay)?.[1]);

      expect(x).toBeCloseTo(fit.x + 600 * fit.scale, 1);
    });

    it('draws the ring of the largest cursor at its size, so its line stays fine instead of being scaled up', () => {
      const click = {
        version: 1,
        size: [1024, 768],
        events: [
          { t: 1, x: 300, y: 300, type: 'down' },
          { t: 1.1, x: 300, y: 300, type: 'up' },
        ],
      };
      const e = env();
      const chains = walkthroughGraph(layout({ track: click, size: 4 }), e);
      const ring = parseCursorSpriteUrl((e.inputs.get('wlk_ring') as { url: string }).url);
      const grow = String(
        chains.find((c) => c.outputs?.includes('wlk_rg0'))?.filters.find((f) => f.type === 'scale')?.value
      );

      expect(ring?.scale).toBeGreaterThan(8);
      expect(grow).toContain(`trunc(${cursorSpriteLayout(ring as NonNullable<typeof ring>).w / 2}*`);
    });
  });

  describe('fix round 3', () => {
    it('follows a long busy track for the first 18,000 frames only, fast, with a sensible key count', () => {
      const zigzag = Array.from({ length: 5000 }, (_, i) => move(i * 0.72, i % 2 ? 0 : 1024, i % 2 ? 0 : 768));

      for (const smoothing of ['off', 'medium'] as const) {
        const warn = vi.fn();
        const started = performance.now();
        const chains = walkthroughGraph(
          layout({ track: { version: 1, size: [1024, 768], events: zigzag }, smoothing }),
          env({ warn, duration: 3600, fps: 60 })
        );
        const keys = (cursorOverlay(chains).x.match(/clip\(\(t-/g) ?? []).length + 1;

        expect(performance.now() - started).toBeLessThan(4000);
        expect(keys).toBeGreaterThanOrEqual(48);
        expect(keys).toBeLessThanOrEqual(96);
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_track_capped\].*18000 frames/));
      }
    });

    it('neither warns nor changes the path of a short clip cut from a long recording', () => {
      const early = [move(0.2, 100, 100), move(1, 500, 300), move(2.5, 200, 600), move(6, 900, 100)];
      const late = Array.from({ length: 50 }, (_, i) => move(700 + i * 20, (i * 37) % 1024, 300));
      const warn = vi.fn();
      const long = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events: [...early, ...late] }, idle: false }),
        env({ warn })
      );
      const short = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events: early }, idle: false }),
        env()
      );

      expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/cursor_track_capped/));
      expect(cursorOverlay(long)).toEqual(cursorOverlay(short));
    });

    it('heads for the first event past the span, so the cursor rests partway rather than snapping back', () => {
      const events = [move(0.2, 0, 300), move(1000, 1000, 300)];
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events }, smoothing: 'off', idle: false }),
        env({ duration: 1200, fps: 30 })
      );

      expect(cursorOverlay(chains).x).toContain('clip((t-');
    });

    it('draws the cursor under the zoom focus on the supersampled capture, after the redaction and before the camera', () => {
      const warn = vi.fn();
      const e = env({ warn });
      const zoom = { style: 'zoom', steps: [{ at: 0.5, rect: { x: 100, y: 100, w: 300, h: 200 } }] };
      const redact = [{ x: 0, y: 0, w: 50, h: 50 }];
      const l = layout({ track: TRACK }, { focus: zoom, redact });
      const chains = walkthroughGraph(l, e);
      const index = (match: (c: FilterGraphChain) => boolean | undefined) => chains.findIndex((c) => match(c) === true);
      const supersampled = chains[index((c) => c.outputs?.includes('wlk_s'))];
      const filmed = chains[index((c) => c.inputs?.includes('wlk_z'))];
      const fit = walkthroughPlace(l, e).fit as NonNullable<ReturnType<typeof walkthroughPlace>['fit']>;
      const plain = env();

      walkthroughGraph(layout({ track: TRACK }), plain);

      expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/cursor_unavailable/));
      expect(supersampled.filters.at(-1)).toEqual({ type: 'scale', value: '2048:1536:flags=lanczos' });
      expect(filmed.filters[0].type).toBe('zoompan');
      expect(filmed.outputs).toEqual(['wlk_p']);
      // Redaction, then the cursor, then the camera: by the wiring, not the order of the chains.
      expect(upstream(chains, 'wlk_s')).toContain('wlk_r');
      expect(upstream(chains, 'wlk_z')).toEqual(expect.arrayContaining(['wlk_s', 'wlk_cur']));
      expect(upstream(chains, 'wlk_p')).toContain('wlk_z');
      expect(upstream(chains, 'wlk_r')).not.toContain('wlk_cur');
      // On the supersampled capture the track is 2x its capture px, and the sprite 2/fit its pane size, drawn on the grid.
      expect(shownAt(chains, e, 1.65).x).toBeCloseTo(2 * 500, 0);
      expect(shownAt(chains, e, 1.65).y).toBeCloseTo(2 * 300, 0);
      expect(spriteOf(e).spec?.scale).toBeCloseTo(((spriteOf(plain).spec?.scale as number) * 2) / fit.scale, 1);
      expect(spriteOf(e).spec?.grid).toBe(4);
    });

    it('draws the cursor on the plain pane when the zoom camera cannot run', () => {
      const warn = vi.fn();
      const zoom = { style: 'zoom', steps: [{ at: 0.5, rect: { x: 100, y: 100, w: 300, h: 200 } }] };
      const chains = walkthroughGraph(
        layout({ track: TRACK }, { focus: zoom }),
        env({ warn, missing: new Set(['zoompan']) })
      );

      expect(chains.find((c) => c.outputs?.includes('wlk_p'))?.inputs).toContain('wlk_cur');
      expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/cursor_unavailable/));
    });
  });

  describe('screen studio options', () => {
    it('draws each skin in its own colours unless the layout names some', () => {
      for (const [skin, color, outline] of [
        ['arrow', '111111', 'ffffff'],
        ['arrow-light', 'ffffff', '111111'],
        ['arrow-bold', 'ffffff', '111111'],
        ['arrow-sketch', 'ffffff', '1d1d1f'],
        ['ibeam', '111111', 'ffffff'],
        ['arrow-round', '111111', 'ffffff'],
        ['touch', '6e6e78', 'ffffff'],
        ['grab', '111111', 'ffffff'],
      ] as const) {
        const e = env();

        walkthroughGraph(layout({ track: TRACK, skin }), e);
        expect(spriteOf(e).spec).toMatchObject({ skin, color, outline });
      }

      const e = env();

      walkthroughGraph(layout({ track: TRACK, skin: 'arrow-light', outline: '#ff0000' }), e);
      expect(spriteOf(e).spec).toMatchObject({ color: 'ffffff', outline: 'ff0000' });
    });

    const KINDS = {
      version: 1,
      size: [1024, 768],
      events: [
        { t: 0.2, x: 100, y: 100, type: 'move', kind: 'arrow' },
        { t: 1, x: 300, y: 200, type: 'move', kind: 'hand' },
        { t: 2, x: 500, y: 300, type: 'move', kind: 'ibeam' },
        { t: 3, x: 600, y: 300, type: 'move', kind: 'arrow' },
      ],
    };

    it('follows the chosen skin and ignores the page cursor by default', () => {
      const e = env();
      const chains = walkthroughGraph(layout({ track: KINDS }), e);
      const plain = env();

      const without = walkthroughGraph(
        layout({ track: { ...KINDS, events: KINDS.events.map(({ kind: _, ...event }) => event) } }),
        plain
      );

      expect(chains).toEqual(without);
      expect([...e.inputs.keys()].filter((key) => key.startsWith('wlk_cursor'))).toEqual(['wlk_cursor']);
      expect(filters(chains).some((f) => f.type === 'overlay' && String(f.value).includes('enable='))).toBe(false);
    });

    it('with follow page, switches to the hand over a link and the I-beam over text, on the frame of the event', () => {
      const e = env();
      const chains = walkthroughGraph(layout({ track: KINDS, follow: 'page', skin: 'arrow-light' }), e);
      const skins = [...e.inputs.entries()]
        .filter(([key]) => key.startsWith('wlk_cursor'))
        .map(([, source]) => parseCursorSpriteUrl((source as { url: string }).url));
      const overlays = filters(chains).filter((f) => f.type === 'overlay' && String(f.value).includes('enable='));

      expect(skins.map((spec) => spec?.skin)).toEqual(['arrow-light', 'hand', 'ibeam']);
      // One look for every kind: the light arrow's colours.
      expect(new Set(skins.map((spec) => `${spec?.color}/${spec?.outline}`))).toEqual(new Set(['ffffff/111111']));
      expect(overlays).toHaveLength(3);
      // The hand from the first frame at or after 1 s (30 fps): half a frame before it.
      expect(String(overlays[1].value)).toContain(`gte(t,${(29.5 / 30).toFixed(6).replace(/0+$/, '')})`);
    });

    it('with follow page, draws the cursors of a page you drag, draw and resize on', () => {
      const kinds = ['grab', 'grabbing', 'crosshair', 'not-allowed', 'resize-x', 'resize-y'];
      const events = kinds.map((kind, i) => ({ t: 0.3 + i * 0.3, x: 100 + i * 60, y: 200, type: 'move', kind }));
      const e = env();

      walkthroughGraph(layout({ track: { version: 1, size: [1024, 768], events }, follow: 'page' }), e);

      const skins = [...e.inputs.entries()]
        .filter(([key]) => key.startsWith('wlk_cursor'))
        .map(([, source]) => parseCursorSpriteUrl((source as { url: string }).url)?.skin);

      expect(skins).toEqual(['arrow', ...kinds]);
    });

    it('caps the page cursor switches, holding the last kind after them, with an advisory', () => {
      const warn = vi.fn();
      const events = Array.from({ length: 400 }, (_, i) => ({
        t: i * 0.05,
        x: 100 + i,
        y: 100,
        type: 'move',
        kind: i % 2 ? 'hand' : 'arrow',
      }));
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events }, follow: 'page' }),
        env({ warn, duration: 20 })
      );
      const enables = filters(chains)
        .filter((f) => f.type === 'overlay')
        .map((f) => String(f.value).match(/gte\(t,/g)?.length ?? 0);

      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_kind_switches_capped\].*first 48/));
      expect(enables.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(48);
    });

    // A path that ends far from where it began: no press, so the overlay x is the plain path less the hotspot.
    const AWAY = {
      version: 1,
      size: [1024, 768],
      events: [
        { t: 0.2, x: 100, y: 100, type: 'move' },
        { t: 1.2, x: 900, y: 600, type: 'move' },
      ],
    };

    // Whether an opacity step dims the cursor at `t`.
    function hiddenAt(chains: FilterGraphChain[], t: number): boolean {
      return filters(chains)
        .filter((f) => f.type === 'colorchannelmixer')
        .some((f) => {
          const gate = /enable='([^']*)'/.exec(String(f.value))?.[1];

          return gate === undefined || evaluateExpr(gate, { t }) !== 0;
        });
    }

    function hotspotX(chains: FilterGraphChain[], e: ReturnType<typeof env>): (t: number) => number {
      return (t) => shownAt(chains, e, t).x;
    }

    it('with loop, glides back to where the cursor began over the last 0.6 s, so the clip loops seamlessly', () => {
      const e = env({ duration: 4 });
      const l = layout({ track: AWAY, loop: true, idle: false });
      const at = hotspotX(walkthroughGraph(l, e), e);
      const fit = walkthroughPlace(l, e).fit as NonNullable<ReturnType<typeof walkthroughPlace>['fit']>;
      const [first, last] = [fit.x + 100 * fit.scale, fit.x + 900 * fit.scale];

      expect(at(3.3)).toBeCloseTo(last, 0);
      expect(at(4)).toBeCloseTo(first, 0);
      expect(at(0)).toBeCloseTo(first, 0);
      // Eased: past half way back at the middle of the glide, still moving.
      expect(at(3.7)).toBeLessThan((first + last) / 2);
      expect(at(3.7)).toBeGreaterThan(first + 1);
    });

    it('keeps a looping cursor on at both ends, idle or not', () => {
      const chains = walkthroughGraph(layout({ track: AWAY, loop: { duration: 0.5 } }), env({ duration: 6 }));

      expect(hiddenAt(chains, 0)).toBe(false);
      expect(hiddenAt(chains, 6 - 1 / 30)).toBe(false);
      // In between it still rests and fades.
      expect(hiddenAt(chains, 4)).toBe(true);
    });

    it('skips the loop of a clip shorter than twice its glide, and says so', () => {
      const warn = vi.fn();
      const e = env({ duration: 1, warn });
      const at = hotspotX(walkthroughGraph(layout({ track: AWAY, loop: { duration: 0.6 }, idle: false }), e), e);
      const plain = env({ duration: 1 });
      const without = hotspotX(walkthroughGraph(layout({ track: AWAY, idle: false }), plain), plain);

      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_loop_skipped\].*twice/));
      expect(at(1)).toBeCloseTo(without(1), 6);
    });

    it('draws nothing with visible false, and says nothing, even for a track the host did not load', () => {
      const warn = vi.fn();
      const e = env({ warn });
      const hidden = walkthroughGraph(layout({ track: 'not-loaded.cursor.json', visible: false }), e);

      expect(hidden).toEqual(walkthroughGraph(layout(undefined), env()));
      expect(warn).not.toHaveBeenCalled();
      expect(walkthroughGraph(layout({ track: TRACK, visible: false }), env())).toEqual(
        walkthroughGraph(layout(undefined), env())
      );
    });

    it('keeps the cursor fully on through a glide longer than the idle gap, and on the last frame', () => {
      const e = env({ duration: 8 });
      const chains = walkthroughGraph(layout({ track: AWAY, loop: { duration: 3 } }), e);

      // The glide runs from 5 s to 8 s: the cursor never fades in it, and is fully back on the last frame.
      for (const t of [5, 5.5, 6, 6.5, 6.75, 7, 7.5, 7.85, 8 - 1 / 30]) expect(hiddenAt(chains, t)).toBe(false);
      expect(hiddenAt(chains, 4)).toBe(true);
    });

    it('ignores kind changes at or after the clip end: no cap, no sprite, no switch', () => {
      const warn = vi.fn();
      const base = [
        { t: 0.2, x: 100, y: 100, type: 'move', kind: 'arrow' },
        { t: 1, x: 300, y: 200, type: 'move', kind: 'arrow' },
      ];
      const late = Array.from({ length: 100 }, (_, i) => ({
        t: 4 + i * 0.05,
        x: 300,
        y: 200,
        type: 'move',
        kind: i % 2 ? 'arrow' : 'hand',
      }));
      const e = env({ warn });
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events: [...base, ...late] }, follow: 'page' }),
        e
      );
      const plain = env();
      const without = walkthroughGraph(
        layout({
          track: { version: 1, size: [1024, 768], events: [...base, ...late.map(({ kind: _, ...event }) => event)] },
          follow: 'page',
        }),
        plain
      );

      expect(warn).not.toHaveBeenCalledWith(expect.stringMatching(/cursor_kind_switches_capped/));
      expect([...e.inputs.keys()].filter((key) => key.startsWith('wlk_cursor'))).toEqual(['wlk_cursor']);
      expect(chains).toEqual(without);
    });

    it('starts the page cursor on the kind set before the clip start, from the first frame', () => {
      const e = env();
      // The trim skips the first second of the capture: the hand is set at -0.5 s in clip time.
      const events = [
        { t: 0.5, x: 100, y: 100, type: 'move', kind: 'hand' },
        { t: 1.5, x: 200, y: 100, type: 'move', kind: 'hand' },
        { t: 3, x: 300, y: 100, type: 'move', kind: 'arrow' },
      ];
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events }, follow: 'page' }, { trim: { from: 1 } }),
        e
      );
      const skins = [...e.inputs.entries()]
        .filter(([key]) => key.startsWith('wlk_cursor'))
        .map(([, source]) => parseCursorSpriteUrl((source as { url: string }).url)?.skin);
      const overlays = filters(chains).filter((f) => f.type === 'overlay');

      expect(skins).toEqual(['hand', 'arrow']);
      // The hand shows from frame 0: its window has no lower bound; the arrow takes over at 2 s.
      expect(String(overlays[0].value)).toMatch(/enable='lt\(t,/);
      expect(String(overlays[1].value)).toMatch(/enable='gte\(t,/);
    });

    it('with follow page and loop, the sprite at the seam is the first one, switching where the glide starts', () => {
      const e = env({ duration: 6 });
      const events = [
        { t: 0.2, x: 100, y: 100, type: 'move', kind: 'arrow' },
        { t: 2, x: 900, y: 600, type: 'move', kind: 'hand' },
      ];
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events }, follow: 'page', loop: true, idle: false }),
        e
      );
      const [arrow, hand] = filters(chains)
        .filter((f) => f.type === 'overlay')
        .map((f) => String(f.value));
      const edges = (value: string) => [...value.matchAll(/(?:gte|lt)\(t,([\d.]+)\)/g)].map((m) => Number(m[1]));
      const start = 5.4 - 0.5 / 30;

      // The arrow shows again from the glide start to the end; the hand until then.
      expect(edges(arrow).some((t) => Math.abs(t - start) < 1e-4)).toBe(true);
      expect(arrow).toMatch(/gte\(t,[\d.]+\)\+gte\(t,[\d.]+\)|lt\(t,[\d.]+\)\+gte\(t,[\d.]+\)/);
      expect(edges(hand).some((t) => Math.abs(t - start) < 1e-4)).toBe(true);
      expect(hand).toMatch(/lt\(t,/);
    });

    it('cuts a press still held when the glide starts at the glide start, with no ripple after it', () => {
      const events = [
        { t: 0.2, x: 100, y: 100, type: 'move' },
        { t: 1, x: 900, y: 600, type: 'move' },
        { t: 5.3, x: 900, y: 600, type: 'down' },
        { t: 5.5, x: 900, y: 600, type: 'up' },
      ];
      const chains = walkthroughGraph(
        layout({ track: { version: 1, size: [1024, 768], events }, loop: true, idle: false }),
        env({ duration: 6 })
      );
      const scales = filters(chains)
        .filter((f) => f.type === 'scale' && String(f.value).includes('eval=frame'))
        .map((f) => String(f.value));

      expect(JSON.stringify(chains)).not.toMatch(/wlk_ring/);
      // Pressed from 5.3 s, released at the glide start (5.4 s): nothing refers to the recorded release.
      expect(scales.some((value) => value.includes('5.4'))).toBe(true);
      expect(scales.join('')).not.toContain('5.5');
    });

    it('never hides the cursor once it appeared with idle false', () => {
      const chains = walkthroughGraph(layout({ track: AWAY, idle: false }), env({ duration: 6 }));

      for (const t of [0.2, 2, 4, 5.9]) expect(hiddenAt(chains, t)).toBe(false);
      expect(hiddenAt(walkthroughGraph(layout({ track: AWAY }), env({ duration: 6 })), 4)).toBe(true);
    });
  });

  describe('sub-pixel and motion blur (#259)', () => {
    const SLOW = { version: 1, size: [1024, 768], events: [move(0.2, 100, 100), move(3.8, 130, 112)] };

    it('glides a slow cursor by fractions of a pixel, never stepping a whole one', () => {
      const e = env();
      const chains = walkthroughGraph(layout({ track: SLOW, smoothing: 'off', idle: false }), e);
      const xs = Array.from({ length: 90 }, (_, i) => shownAt(chains, e, 0.5 + i / 30).x);
      const steps = xs.slice(1).map((x, i) => x - xs[i]);

      expect(Math.max(...steps)).toBeLessThan(0.5);
      expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-9);
      // Fractional positions do occur: the hotspot is not on whole pixels.
      expect(xs.some((x) => Math.abs(x - Math.round(x)) > 0.2)).toBe(true);
    });

    it('keeps the crop inside the sprite margin and the hotspot on the path, at rest and pressed', () => {
      const e = env();
      const l = layout({ track: TRACK, idle: false, click: { pressScale: 0.5 } });
      const chains = walkthroughGraph(l, e);
      const fit = walkthroughPlace(l, e).fit as NonNullable<ReturnType<typeof walkthroughPlace>['fit']>;
      const leg = chains.find((c) => c.outputs?.[0] === 'wlk_cur') as FilterGraphChain;
      const [, cx] = /x='([^']*)'/.exec(String(leg.filters.find((f) => f.type === 'crop')?.value)) as RegExpExecArray;

      for (let i = 0; i < 120; i++) {
        const c = evaluateExpr(cx, { t: i / 30 }) as number;

        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(8);
      }

      // Mid press (scale 0.5) and at rest after it, the hotspot is on the click within a quarter pixel and the scale's
      // even rounding.
      for (const t of [1.65, 2.5]) {
        expect(Math.abs(shownAt(chains, e, t).x - (fit.x + 500 * fit.scale))).toBeLessThan(0.6);
        expect(Math.abs(shownAt(chains, e, t).y - (fit.y + 300 * fit.scale))).toBeLessThan(0.6);
      }
    });

    it('draws no ghost without motionBlur, and leaves the graph as it was', () => {
      const chains = walkthroughGraph(layout({ track: TRACK }), env());

      expect(JSON.stringify(chains)).not.toMatch(/wlk_g/);
      expect(walkthroughGraph(layout({ track: TRACK, motionBlur: false }), env())).toEqual(chains);
    });

    it('trails three fading ghosts behind a fast flick, only over its fast frames', () => {
      const flick = {
        version: 1,
        size: [1024, 768],
        events: [move(0.5, 100, 400), move(0.7, 900, 400), move(3, 900, 400)],
      };
      const e = env();
      const chains = walkthroughGraph(layout({ track: flick, smoothing: 'off', idle: false, motionBlur: true }), e);
      const ghosts = chains.filter((c) => c.inputs?.[1]?.startsWith('wlk_ga'));
      const alphas = chains
        .filter((c) => c.outputs?.[0]?.startsWith('wlk_ga'))
        .map((c) => Number(/aa=([0-9.]+)/.exec(String(c.filters[0].value))?.[1]));
      const gate = /enable='([^']*)'/.exec(String(ghosts[0].filters[0].value))?.[1] as string;
      const leg = chains.find((c) => c.outputs?.[0] === 'wlk_cur') as FilterGraphChain;

      expect(ghosts).toHaveLength(3);
      expect(leg.filters.at(-1)).toEqual({ type: 'split', value: '4' });
      expect(alphas).toEqual([0.45, 0.25, 0.12]);
      expect(evaluateExpr(gate, { t: 0.6 })).not.toBe(0);
      expect(evaluateExpr(gate, { t: 0.3 })).toBe(0);
      expect(evaluateExpr(gate, { t: 1.5 })).toBe(0);
      // The cursor is laid last, over its ghosts.
      expect(chains.find((c) => c.outputs?.includes('wlk_p'))?.inputs?.[1]).toBe('wlk_cur');
      // A ghost lags: at the flick's middle it is behind the cursor.
      const ghostX = /^x='([^']*)'/.exec(String(ghosts[2].filters[0].value))?.[1] as string;
      const cursorX = /^x='([^']*)'/.exec(
        String(chains.find((c) => c.inputs?.[1] === 'wlk_cur')?.filters[0].value)
      )?.[1] as string;

      expect(evaluateExpr(ghostX, { t: 0.6 }) as number).toBeLessThan(evaluateExpr(cursorX, { t: 0.6 }) as number);
    });

    it('trails nothing below the threshold', () => {
      const chains = walkthroughGraph(layout({ track: SLOW, smoothing: 'off', motionBlur: { threshold: 5 } }), env());

      expect(JSON.stringify(chains)).not.toMatch(/wlk_ga/);
    });

    it('caps the fast windows at 24 a clip, fast and small, at the worst the schema allows', () => {
      // 5,000 events: 40 flicks, each a fast move then 123 still events, as many separate fast windows as the keys
      // can hold (a busier track simplifies into slow glides, with fewer windows).
      const zigzag = Array.from({ length: 5000 }, (_, i) => {
        const [flick, j] = [Math.floor(i / 125), i % 125];
        const x = (flick + (j > 0 ? 1 : 0)) % 2 ? 1024 : 0;

        return { ...move(flick * 2 + (j > 0 ? 0.1 + (j - 1) * 0.015 : 0), x, 300), kind: KINDS[flick % 3] };
      });
      const warn = vi.fn();
      const started = performance.now();
      const chains = walkthroughGraph(
        layout({
          track: { version: 1, size: [1024, 768], events: zigzag },
          smoothing: 'off',
          follow: 'page',
          motionBlur: true,
        }),
        env({ warn, duration: 3600, fps: 60 })
      );
      const gates = filters(chains)
        .filter((f) => f.type === 'overlay')
        .map((f) => String(f.value).match(/between\(t,/g)?.length ?? 0);

      expect(performance.now() - started).toBeLessThan(4000);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_blur_capped\] walkthrough pane:.*first 24/));
      expect(Math.max(...gates)).toBeLessThanOrEqual(24);
      // Three skins, each the cursor and its three ghosts, and the frame overlay.
      expect(filters(chains).filter((f) => f.type === 'overlay').length).toBe(13);
      expect(JSON.stringify(chains).length).toBeLessThan(256 * 1024);
    });
  });
  describe('review of #259', () => {
    // Presses that overlap (here all at one instant) once summed past one, so the factor fell under pressScale, the
    // crop left the sprite's margin and the factor could reach 0 in a division.
    it.each([
      [2, 0.5],
      [8, 0.85],
    ])('keeps %i simultaneous presses at %f inside the margin, never dividing by 0', (count, depth) => {
      const events = [
        move(0.1, 500, 300),
        ...Array.from({ length: count }, () => [
          { t: 1, x: 500, y: 300, type: 'down' },
          { t: 1, x: 500, y: 300, type: 'up' },
        ]).flat(),
        move(3, 500, 300),
      ];
      const track = { version: 1, size: [1024, 768], events };
      const chains = walkthroughGraph(layout({ track, idle: false, click: { pressScale: depth } }), env());
      const leg = chains.find((c) => c.outputs?.[0] === 'wlk_cur') as FilterGraphChain;
      const crop = String(leg.filters.find((f) => f.type === 'crop')?.value);
      const [, cx, cy] = /x='([^']*)':y='([^']*)'$/.exec(crop) as RegExpExecArray;
      const width = /^w='([^']*)'/.exec(String(leg.filters.find((f) => f.type === 'scale')?.value))?.[1] as string;
      const at = (expr: string, t: number) => evaluateExpr(expr, { t }) as number;
      const rest = at(width, 0);
      const frames = Array.from({ length: 90 }, (_, n) => n / 30);

      for (const t of frames) {
        for (const value of [at(cx, t), at(cy, t)]) {
          expect(Number.isFinite(value)).toBe(true);
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThanOrEqual(8);
        }
        expect(at(width, t)).toBeGreaterThanOrEqual(Math.floor(rest * depth) - 2);
      }
    });

    it('places every key of a long path within a hundredth of a pixel, with no drift from rounded steps', () => {
      // 96 keys 0.335 px apart: each step rounds to 0.34 (or 0.33), which summed over 95 steps drifted half a pixel.
      const keys = Array.from({ length: 96 }, (_, i) => ({ t: i * 0.1, x: 10 + i * 0.335, y: 200 - i * 0.665 }));
      const [x, y] = [linearExpr(keys, 'x', 0), linearExpr(keys, 'y', 0)];

      for (const key of keys) {
        expect(Math.abs((evaluateExpr(x, { t: key.t }) as number) - key.x)).toBeLessThanOrEqual(0.011);
        expect(Math.abs((evaluateExpr(y, { t: key.t }) as number) - key.y)).toBeLessThanOrEqual(0.011);
      }
    });

    it('asks the build for split and colorchannelmixer when the cursor blurs', () => {
      const flick = { version: 1, size: [1024, 768], events: [move(0.5, 100, 400), move(0.7, 900, 400)] };
      const warn = vi.fn();
      const blurred = walkthroughGraph(
        layout({ track: flick, motionBlur: true }),
        env({ warn, missing: new Set(['split']) })
      );
      const sharp = walkthroughGraph(layout({ track: flick }), env({ missing: new Set(['split']) }));

      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^\[cursor_unavailable\] walkthrough pane: .*no split/));
      expect(JSON.stringify(blurred)).not.toMatch(/wlk_cur/);
      expect(JSON.stringify(sharp)).toMatch(/wlk_cur/);
    });
  });
});
