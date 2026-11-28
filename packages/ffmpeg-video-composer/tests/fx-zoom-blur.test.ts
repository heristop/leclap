import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';
import { zoomBlurHit } from '@/editor/presets/fx-zoom-blur';
import type { FxContext } from '@/editor/presets/fx-kit';

// fx "zoom-blur": N progressively upscaled copies of the frame, centre-cropped back to size and blended at
// decreasing opacity, so every edge streaks away from `center` at the hit and settles to the clean picture.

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

  it('blends one upscaled copy per sample over a tap of the picture, at decreasing opacity', () => {
    const { text } = fx({ samples: 4 });

    expect(text).toContain('[fx0_tap]trim=start=0.3');
    expect(text).toContain('zoompan=');
    expect(opacities(text)).toEqual([1 / 2, 1 / 3, 1 / 4, 1 / 5].map((value) => Number(value.toFixed(4))));
    expect(opacities(fx({ samples: 3 }).text)).toHaveLength(3);
    expect(opacities(fx({ samples: 5 }).text)).toHaveLength(5);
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

    expect(zoomBlurHit(pass, 0.5)).toBe(0);
    expect(zoomBlurHit(pass, 1)).toBe(1);
    expect(zoomBlurHit(pass, 1.25)).toBeCloseTo(0.5, 5);
    expect(zoomBlurHit(pass, 1.5)).toBe(0);
    expect(zoomBlurHit(rhythm, 2)).toBe(1);
    expect(zoomBlurHit(rhythm, 2.25)).toBeCloseTo(0.5, 5);
    expect(zoomBlurHit(rhythm, 1.75)).toBe(0);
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
  });
});
