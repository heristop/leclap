import { beforeAll, describe, expect, it } from 'vitest';
import { CAPABILITY_FEATURES, probedCapabilities, type CapabilityReport } from '@/core/capabilities';
import { engineCapabilities, hasFilter } from '@/editor/utils/filter-compat';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { fisheyePlan, lensSource, type FisheyePlan } from '@/editor/presets/fx-fisheye';
import type { FxContext } from '@/editor/presets/fx-kit';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';

// fx "fisheye": a barrel distortion of the target (lenscorrection with positive coefficients), zoomed in just
// enough that the unmapped corners never show, held for the effect's duration.

const fx = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'fisheye', duration: 2, ...graphic }, options);

interface Lens {
  cx: number;
  cy: number;
  k1: number;
  k2: number;
}

function lens(text: string): Lens {
  const m = /lenscorrection=cx=([\d.]+):cy=([\d.]+):k1=(-?[\d.]+):k2=(-?[\d.]+):i=bilinear/.exec(text);

  if (!m) throw new Error(`no lenscorrection in ${text}`);

  return { cx: Number(m[1]), cy: Number(m[2]), k1: Number(m[3]), k2: Number(m[4]) };
}

function ctx(graphic: Record<string, unknown>, w = 1280, h = 720): FxContext<'fisheye'> {
  const target = { x: 0, y: 0, w, h, radius: 0, mask: 'none' };

  return { target, graphic, random: () => 0.5 } as unknown as FxContext<'fisheye'>;
}

/** Every point on the crop rectangle's boundary samples the target picture inside its bounds. */
function staysInside(plan: FisheyePlan, w: number, h: number): boolean {
  const { x, y, w: cw, h: ch } = plan.crop;
  const steps = 48;
  const edge = Array.from({ length: steps + 1 }, (_, i) => i / steps).flatMap((u) => [
    [x + u * (cw - 1), y],
    [x + u * (cw - 1), y + ch - 1],
    [x, y + u * (ch - 1)],
    [x + cw - 1, y + u * (ch - 1)],
  ]);

  return edge.every(([px, py]) => {
    const [sx, sy] = lensSource(plan, w, h, px, py);

    return sx >= 0 && sx <= w - 1 && sy >= 0 && sy <= h - 1;
  });
}

const EDGE_CENTERS = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: 1, y: 1 },
  { x: 0.002, y: 0.5 },
  { x: 0.995, y: 0.5 },
];

describe('fx fisheye', () => {
  it('is a registered primitive with validated fields', () => {
    expect(FX_PRIMITIVES.fisheye).toBeDefined();
    expect(
      FxGraphicSchema.safeParse({
        type: 'fx',
        effect: 'fisheye',
        strength: 0.6,
        center: { x: 0.3, y: 0.7 },
        curve: 0.5,
      }).success
    ).toBe(true);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'fisheye', strength: 1.5 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'fisheye', strength: 0.01 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'fisheye', center: { x: 1.2, y: 0.5 } }).success).toBe(
      false
    );
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'fisheye', curve: -0.1 }).success).toBe(false);
  });

  it('distorts a tap of the picture, zooms past the empty corners and composites it back', () => {
    const { text } = fx({ strength: 0.6, curve: 0 });

    expect(text).toContain('[fx0_tap]trim=start=0.3,split=2[fx0_fa][fx0_fb]');
    expect(text).toMatch(
      /\[fx0_fb\]lenscorrection=cx=0\.5:cy=0\.5:k1=[\d.]+:k2=0:i=bilinear,crop=\d+:\d+:\d+:\d+,scale=1280:720:flags=bicubic,setsar=1\[fx0_fz\]/
    );
    expect(text).toContain('[fx0_fa][fx0_fz]overlay=x=0:y=0');
    expect(lens(text).k1).toBeGreaterThan(0);
  });

  it('scales with strength, and curve moves the weight from k1 to k2', () => {
    const gentle = lens(fx({ strength: 0.3, curve: 0 }).text);
    const strong = lens(fx({ strength: 0.9, curve: 0 }).text);
    const edges = lens(fx({ strength: 0.6, curve: 1 }).text);

    expect(strong.k1).toBeGreaterThan(gentle.k1);
    expect(gentle.k2).toBe(0);
    expect(edges.k1).toBe(0);
    expect(edges.k2).toBeGreaterThan(0);
    expect(Math.max(strong.k1, edges.k2)).toBeLessThanOrEqual(1);
  });

  it('puts the lens axis at the centre', () => {
    const { cx, cy } = lens(fx({ center: { x: 0.25, y: 0.8 } }).text);

    expect(cx).toBeCloseTo(0.25, 5);
    expect(cy).toBeCloseTo(0.8, 5);
  });

  it('never samples outside the picture inside the kept crop, whatever the strength, curve, centre or shape', () => {
    const shapes: Array<[number, number]> = [
      [1280, 720],
      [720, 1280],
      [400, 400],
      [200, 100],
    ];

    const centers = [
      { x: 0.5, y: 0.5 },
      { x: 0.2, y: 0.8 },
      { x: 1, y: 0 },
    ];
    const cases = shapes.flatMap(([w, h]) =>
      [0.05, 0.4, 1].flatMap((strength) =>
        [0, 0.5, 1].flatMap((curve) => centers.map((center) => ({ w, h, strength, curve, center })))
      )
    );

    for (const { w, h, strength, curve, center } of cases) {
      const plan = fisheyePlan(ctx({ strength, curve, center }, w, h));

      expect(staysInside(plan, w, h), JSON.stringify({ w, h, strength, curve, center })).toBe(true);
      expect(plan.zoom).toBeGreaterThanOrEqual(1);
      expect(plan.crop.w % 2).toBe(0);
      expect(plan.crop.h % 2).toBe(0);
      expect(plan.crop.x + plan.crop.w).toBeLessThanOrEqual(w);
      expect(plan.crop.y + plan.crop.h).toBeLessThanOrEqual(h);
    }
  });

  it('keeps the documented zoom ceiling for a centre on the edge, at any strength', () => {
    for (const center of EDGE_CENTERS) {
      for (const strength of [0.05, 0.5, 1]) {
        const plan = fisheyePlan(ctx({ strength, center }));

        expect(plan.zoom, JSON.stringify({ center, strength })).toBeLessThan(1.6);
        expect(staysInside(plan, 1280, 720), JSON.stringify({ center, strength })).toBe(true);
      }
    }
  });

  it('skips a target too small for the axis clamp, and ends the graph in square pixels', () => {
    expect(lowerGraphic({ effect: 'fisheye', duration: 2 }, { scale: '2:2' }).warnings.join()).toContain('fx_skipped');
    expect(fx().text).toMatch(/scale=1280:720:flags=bicubic,setsar=1\[fx0_fz\]/);
  });

  it('zooms more as the distortion grows', () => {
    const zoom = (strength: number): number => fisheyePlan(ctx({ strength, curve: 0.3 })).zoom;

    expect(zoom(0.2)).toBeLessThan(zoom(0.6));
    expect(zoom(0.6)).toBeLessThan(zoom(1));
    expect(zoom(1)).toBeLessThan(2);
  });

  it('is off at intensity 0 and scales strength with intensity', () => {
    expect(fx({ intensity: 0 }).filters).toEqual([]);
    expect(lens(fx({ strength: 0.8, intensity: 0.5 }).text).k1).toBeCloseTo(lens(fx({ strength: 0.4 }).text).k1, 5);
  });

  it('gates each pass when it repeats, and leaves a single pass ungated', () => {
    const repeated = fx({ duration: 0.5, repeat: 3, every: 1 }).text;

    // Passes at 0.3, 1.3, 2.3 s, each 0.5 s long (mid-frame bounds).
    expect(repeated).toContain(
      "overlay=x=0:y=0:enable='between(t,0.283333,0.783333)+between(t,1.283333,1.783333)+between(t,2.283333,2.783333)'"
    );
    expect(fx({ repeat: 1 }).text).toContain('overlay=x=0:y=0[');
  });

  it('derives its look from the seed when untuned', () => {
    const { text } = fx();

    expect(lens(text).k1).toBeGreaterThan(0);
    expect(fx().text).toBe(text);
    expect(fx({}, { seed: 5 }).text).not.toBe(fx({}, { seed: 6 }).text);
  });

  it('holds the same distortion under reduced motion', () => {
    expect(fx({}, { energy: 0 }).text).toBe(fx({}, { energy: 1 }).text);
    expect(fx({}, { energy: 0 }).warnings).toEqual([]);
  });

  it('skips with a warning when the engine has no lenscorrection', () => {
    const missing = fx({}, { has: (f: string) => f !== 'lenscorrection' });

    expect(missing.filters).toEqual([]);
    expect(missing.warnings.join()).toContain('fx_skipped');
    expect(missing.warnings.join()).toContain('fisheye');
  });

  it('skips on an engine probed without lenscorrection, and keeps it on one probed with it', () => {
    const features = Object.fromEntries(
      CAPABILITY_FEATURES.map((id) => [id, { usable: id === 'lenscorrection' ? 'no' : 'yes', detail: '' }])
    );
    const report = { features, fonts: { fribidi: true, harfbuzz: true } } as unknown as CapabilityReport;
    const probed = engineCapabilities({}, probedCapabilities(report));

    expect(hasFilter(probed, 'lenscorrection')).toBe(false);

    const gated = fx({}, { has: (f: string) => hasFilter(probed, f) });

    expect(gated.text).not.toContain('lenscorrection');
    expect(gated.warnings.join()).toContain('fx_skipped');
    expect(fx({}, { has: () => true }).text).toContain('lenscorrection');
  });
});

describe.skipIf(!hasFfmpeg())('fx fisheye render', () => {
  const W = 640;
  const H = 360;
  // One white vertical line left of centre on black: a barrel bows it away from the centre at mid height.
  const LINE = `color=c=black:s=${W}x${H}:r=30:d=1,drawbox=x=200:y=0:w=6:h=${H}:color=white:t=fill`;
  const GREY = `color=c=0x808080:s=${W}x${H}:r=30:d=1`;
  const SPEC = { base: LINE, width: W, height: H, seconds: 1, dir: testBuildDir('fx-fisheye'), name: 'line' };

  /** The x of the brightest pixel left of centre on a row. */
  const lineX = (frame: Buffer, y: number): number => {
    let best = 0;

    for (let x = 0; x < W / 2; x++) if (lumaAt(frame, W, x, y) > lumaAt(frame, W, best, y)) best = x;

    return best;
  };

  let frames: Buffer[] = [];

  beforeAll(() => {
    frames = renderFrames(SPEC, fx({ strength: 0.8, duration: 0.5 }, { scale: `${W}:${H}`, at: 0.2 }));
  }, 60000);

  it('bows a straight line outward at mid height (barrel), only inside the window', () => {
    const inside = frames[8];

    expect(lineX(frames[2], 180)).toBeCloseTo(203, -1);
    expect(lineX(frames[2], 20)).toBeCloseTo(lineX(frames[2], 180), -1);
    expect(lineX(inside, 180)).toBeLessThan(lineX(inside, 20) - 8);
    expect(lineX(frames[27], 180)).toBeCloseTo(lineX(frames[2], 180), 0);
  });

  it('leaves no empty corner or edge, even at full strength with the axis off-centre', () => {
    const cases = [
      { strength: 1, curve: 0 },
      { strength: 1, curve: 1 },
      { strength: 1, center: { x: 0.15, y: 0.85 } },
    ];

    for (const graphic of cases) {
      const frame = renderFrames(
        { ...SPEC, base: GREY, name: 'grey' },
        fx({ ...graphic, duration: 0.5 }, { scale: `${W}:${H}`, at: 0.2 })
      )[8];
      const probes: Array<[number, number]> = [
        [0, 0],
        [W - 1, 0],
        [0, H - 1],
        [W - 1, H - 1],
        [W / 2, 0],
        [W / 2, H - 1],
        [0, H / 2],
        [W - 1, H / 2],
      ];

      for (const [x, y] of probes) {
        expect(lumaAt(frame, W, x, y), `${JSON.stringify(graphic)} @${x},${y}`).toBeGreaterThan(115);
      }
    }
  });

  it('distorts only inside each pass when it repeats', () => {
    const passes = renderFrames(
      SPEC,
      fx({ strength: 0.8, duration: 0.2, repeat: 2, every: 0.5 }, { scale: `${W}:${H}`, at: 0.1 })
    );
    const bowed = (frame: Buffer): number => lineX(frame, 20) - lineX(frame, 180);

    expect(bowed(passes[5])).toBeGreaterThan(8); // 0.17 s, first pass
    expect(bowed(passes[10])).toBe(0); // 0.33 s, the gap
    expect(bowed(passes[19])).toBeGreaterThan(8); // 0.63 s, second pass
    expect(bowed(passes[27])).toBe(0); // 0.9 s, after
  });
});
