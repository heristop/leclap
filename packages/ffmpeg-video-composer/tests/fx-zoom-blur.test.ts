import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';
import { zoomBlurHit, zoomBlurLook, ZOOM_BLUR_HOLD } from '@/editor/presets/fx-zoom-blur';
import { zoomBlurOpacities } from '@/core/motion/zoom-blur-blend';
import type { FxContext } from '@/editor/presets/fx-kit';

// fx "zoom-blur": N progressively upscaled copies of the frame, centre-cropped back to size and blended
// with the sharp picture weighted above them and the copies fading with their zoom, so every edge streaks
// away from `center` at the hit (held at its peak for a few frames) and settles to the clean picture.

const fx = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'zoom-blur', duration: 0.5, ...graphic }, options);

const opacities = (text: string): number[] =>
  [...text.matchAll(/blend=all_mode=normal:all_opacity=([\d.]+)/g)].map((m) => Number(m[1]));

function filterTypes(lowered: Lowered): string[] {
  return lowered.filters
    .flatMap((filter) => filter.graph ?? [])
    .flatMap((chain) => chain.filters.map((filter) => filter.type));
}

describe('fx zoom-blur', () => {
  it('is a registered primitive with validated fields', () => {
    expect(FX_PRIMITIVES['zoom-blur']).toBeDefined();
    expect(
      FxGraphicSchema.safeParse({
        type: 'fx',
        effect: 'zoom-blur',
        strength: 0.1,
        center: { x: 0.3, y: 0.6 },
        samples: 5,
        smear: 2,
      }).success
    ).toBe(true);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'zoom-blur', strength: 0.9 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'zoom-blur', samples: 2 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'zoom-blur', samples: 6 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'zoom-blur', center: { x: 1.5, y: 0.5 } }).success).toBe(
      false
    );
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'zoom-blur', smear: 9 }).success).toBe(false);
  });

  it('blends one upscaled copy per sample over a tap of the picture, nearer copies heavier', () => {
    const { text } = fx({ samples: 4 });

    expect(text).toContain('[fx0_tap]trim=start=0.3');
    expect(text).toContain('zoompan=');
    expect(opacities(text)).toEqual(zoomBlurOpacities(4));
    expect(opacities(fx({ samples: 3 }).text)).toEqual(zoomBlurOpacities(3));
    expect(opacities(fx({ samples: 5 }).text)).toEqual(zoomBlurOpacities(5));
  });

  it('blends each copy under the accumulated picture: the opacity is the share of what is already there', () => {
    // ffmpeg's `blend` weighs its FIRST input (the accumulated picture) by all_opacity and the second (the new
    // copy) by the rest: a running mean needs total_before / total_after, close to 1, not 1 / (k + 1).
    for (const n of [3, 4, 5]) {
      const opacity = zoomBlurOpacities(n);

      expect(opacity).toHaveLength(n);
      for (const value of opacity) expect(value).toBeGreaterThan(0.5);
      // Later copies join a heavier pile, so they get less of it.
      for (let k = 1; k < n; k++) expect(opacity[k]).toBeGreaterThan(opacity[k - 1]);
    }
  });

  it('keeps the sharp picture the heaviest layer and fades the copies with their zoom', () => {
    for (const n of [3, 4, 5]) {
      const opacity = zoomBlurOpacities(n);
      // Final weight of copy k: its share when it joins (1 - opacity_k), diluted by every later blend.
      const weights = opacity.map((o, k) => opacity.slice(k + 1).reduce((w, later) => w * later, 1 - o));
      const base = opacity.reduce((w, o) => w * o, 1);

      expect(base + weights.reduce((sum, w) => sum + w, 0)).toBeCloseTo(1, 3);
      expect(base).toBeGreaterThan(weights[0]);
      for (let k = 1; k < n; k++) expect(weights[k]).toBeLessThan(weights[k - 1]);
      // The outermost copy still carries a visible share: the streak reaches the full zoom.
      expect(weights[n - 1]).toBeGreaterThan(0.07);
    }
  });

  it('draws the default strength from the seed', () => {
    const look = (seed: number): number => {
      const context = {
        graphic: {},
        random: () => seed,
        target: { w: 1280, h: 720 },
      } as unknown as FxContext<'zoom-blur'>;

      return zoomBlurLook(context).strength;
    };

    expect(look(0)).toBeCloseTo(0.09, 5);
    expect(look(1)).toBeCloseTo(0.13, 5);
  });

  it('keeps the graph bounded by `samples`, however many passes repeat', () => {
    const once = fx({ samples: 4 }).text;
    const repeated = fx({ samples: 4, repeat: 8, every: 0.6 }).text;

    expect(opacities(repeated)).toHaveLength(4);
    expect(repeated.split('zoompan=').length).toBe(once.split('zoompan=').length);
  });

  it('zooms about the centre: a centre away from the middle pans the copies', () => {
    expect(fx({ center: { x: 0.25, y: 0.5 } }).text).toContain('-320*(');
    expect(fx({ center: { x: 0.5, y: 0.5 } }).text).not.toContain('-320*(');
  });

  it('smears over time only when asked', () => {
    expect(fx().text).not.toContain('tmix=');
    expect(fx({ smear: 2 }).text).toContain('tmix=frames=3');
  });

  it('lowers to device filters only, and derives the strength from the seed when untuned', () => {
    const lowered = fx({ smear: 1 });

    expect(filterTypes(lowered).length).toBeGreaterThan(0);
    for (const type of filterTypes(lowered)) expect(DEVICE_FILTERS.has(type), type).toBe(true);
    expect(fx().text).toBe(fx().text);
    expect(fx({}, { seed: 5 }).text).not.toBe(fx({}, { seed: 6 }).text);
  });

  it('exposes the hit curve of the expression to the preview: 1 at the start of a pass, eased to 0, 0 outside', () => {
    const pass = {
      at: 1,
      duration: 0.5,
      passes: 1,
      every: 0.5,
      end: 1.5,
      ease: 'linear',
    } as unknown as FxContext<'zoom-blur'>;
    const rhythm = { ...pass, passes: 2, every: 1, end: 2.5 } as FxContext<'zoom-blur'>;

    const held = pass.duration * ZOOM_BLUR_HOLD;
    const eased = (local: number): number => 1 - (local - held) / (pass.duration - held);

    expect(zoomBlurHit(pass, 0.5)).toBe(0);
    expect(zoomBlurHit(pass, 1)).toBe(1);
    expect(zoomBlurHit(pass, 1.5)).toBe(0);
    expect(zoomBlurHit(rhythm, 2)).toBe(1);
    expect(zoomBlurHit(rhythm, 1.75)).toBe(0);
    // Held at the peak for the first share of the pass, then eased out over the rest.
    expect(zoomBlurHit(pass, 1 + held * 0.99)).toBe(1);
    expect(zoomBlurHit(pass, 1.25)).toBeCloseTo(eased(0.25), 5);
    expect(zoomBlurHit(rhythm, 2.25)).toBeCloseTo(eased(0.25), 5);
  });

  it('holds the peak in the expression too: no decay before the hold ends', () => {
    expect(ZOOM_BLUR_HOLD).toBeGreaterThan(0.1);
    expect(fx({ strength: 0.2 }).text).toContain(`lt(t,${ZOOM_BLUR_HOLD * 0.5})`);
  });

  it('is absent under reduced motion and skipped without zoompan or blend', () => {
    const reduced = fx({}, { energy: 0 });

    expect(reduced.filters).toEqual([]);
    expect(reduced.warnings).toEqual([]);

    for (const missing of ['zoompan', 'blend']) {
      const skipped = fx({}, { has: (f: string) => f !== missing });

      expect(skipped.filters, missing).toEqual([]);
      expect(skipped.warnings.join(), missing).toContain('fx_skipped');
    }
  });
});

describe.skipIf(!hasFfmpeg())('fx zoom-blur render', () => {
  const W = 640;
  const H = 360;
  // A white bar right of the centre on black: the blur streaks it outward, into pixels that start black.
  const BAR = `color=c=black:s=${W}x${H}:r=30:d=1,drawbox=x=400:y=0:w=40:h=${H}:color=white:t=fill`;
  const SPEC = { base: BAR, width: W, height: H, seconds: 1, dir: testBuildDir('fx-zoom-blur'), name: 'bar' };
  let frames: Buffer[] = [];

  beforeAll(() => {
    frames = renderFrames(SPEC, fx({ strength: 0.25, samples: 4 }, { scale: `${W}:${H}`, at: 0.2 }));
  }, 90000);

  it('streaks the bar away from the centre at the hit and returns to the clean picture after the pass', () => {
    const at = (frame: Buffer, x: number): number => lumaAt(frame, W, x, H / 2);

    // Before the hit, and well after it: the bar and its surroundings are untouched.
    expect(at(frames[3], 450)).toBe(16);
    expect(at(frames[28], 450)).toBe(16);
    expect(at(frames[28], 420)).toBeGreaterThan(200);
    // At the hit: light spreads outward of the bar (the outermost copy lands past x = 450), not inward.
    expect(at(frames[6], 450)).toBeGreaterThan(30);
    expect(at(frames[6], 300)).toBe(16);
    // The peak is held for a few frames before it eases out: the streak is as strong on the third frame.
    expect(at(frames[8], 450)).toBe(at(frames[6], 450));
  });
});

describe.skipIf(!hasFfmpeg())('fx zoom-blur render: passes', () => {
  const W = 640;
  const H = 360;
  const dir = testBuildDir('fx-zoom-blur-passes');

  it('does not carry the smear trail of one pass into the next', () => {
    // A flat picture whose luma ramps with time: the blur leaves it flat, so each frame is the tmix mean alone.
    const base = `color=c=gray:s=${W}x${H}:r=30:d=2,format=yuv420p,geq=lum='16+T*100':cb=128:cr=128`;
    const lowered = fx({ repeat: 2, every: 1, smear: 3, duration: 0.5 }, { scale: `${W}:${H}`, at: 0 });
    const frames = renderFrames({ base, width: W, height: H, seconds: 2, dir, name: 'ramp' }, lowered);
    const ramp = (i: number): number => 16 + (100 * i) / 30;
    const mean = (n: number): number => [0, 1, 2, 3].reduce((sum, k) => sum + ramp(Math.max(0, n - k)), 0) / 4;

    for (const n of [30, 31, 32]) {
      expect(Math.abs(lumaAt(frames[n], W, 100, 100) - mean(n)), `frame ${n}`).toBeLessThan(2);
    }
  }, 90000);

  it('leaves the rest and gap frames byte-identical to the picture, chroma included', () => {
    const base = `testsrc2=s=${W}x${H}:r=30:d=2`;
    const spec = { base, width: W, height: H, seconds: 2, dir, name: 'rest' };
    const lowered = fx({ repeat: 2, every: 0.8, duration: 0.5 }, { scale: `${W}:${H}`, at: 0.2 });
    const [frames, plain] = [renderFrames(spec, lowered), renderFrames(spec, null)];
    // Pass 1 runs 0.2-0.7 s and pass 2 1.0-1.5 s: the gap between them and what follows are the plain picture.
    const rest = [...Array.from({ length: 8 }, (_, i) => 22 + i), 46, 50, 55];

    expect(frames).toHaveLength(plain.length);
    for (const n of [0, 5, ...rest]) expect(frames[n].equals(plain[n]), `frame ${n}`).toBe(true);
    // And the pass itself still changes the picture.
    expect(frames[7].equals(plain[7])).toBe(false);
  }, 90000);
});
