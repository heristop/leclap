import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { samenessWarnings } from '@/services/sameness-lint';
import { hasFfmpeg, lowerGraphic, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';

// fx "strobe": brightness spikes (flash), irregular dips (flicker) or cycling tints (rgb), never more than 3 a second.

const FPS = 30;
const fx = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'strobe', duration: 2, ...graphic }, { at: 0, ...options });

interface Window {
  from: number;
  to: number;
}

interface Step {
  y: string;
  u: string;
  v: string;
  windows: Window[];
}

/** One entry per lutyuv the strobe emits, with the windows it is enabled in. */
function steps(text: string): Step[] {
  const pattern = /lutyuv=y='([^']+)':u='([^']+)':v='([^']+)':enable='([^']+)'/g;

  return [...text.matchAll(pattern)].map((m) => ({
    y: m[1],
    u: m[2],
    v: m[3],
    windows: [...m[4].matchAll(/between\(t,(-?[\d.]+),([\d.]+)\)/g)].map((w) => ({
      from: Number(w[1]),
      to: Number(w[2]),
    })),
  }));
}

function pulses(text: string): Window[] {
  return steps(text)
    .flatMap((step) => step.windows)
    .sort((a, b) => a.from - b.from);
}

/** The most pulse starts (frame numbers) in any one-second window. */
function busiestSecond(starts: number[]): number {
  return Math.max(...starts.map((start) => starts.filter((s) => s >= start && s < start + FPS).length));
}

const amountOf = (expression: string): number => Number(/\*([\d.]+)$/.exec(expression)?.[1]);

describe('fx strobe', () => {
  it('is a registered primitive with validated fields', () => {
    expect(FX_PRIMITIVES.strobe).toBeDefined();

    const ok = (fields: Record<string, unknown>) =>
      FxGraphicSchema.safeParse({ type: 'fx', effect: 'strobe', ...fields }).success;

    expect(ok({ mode: 'rgb', rate: 2, width: 0.3, jitter: 0.5 })).toBe(true);
    expect(ok({ mode: 'flicker', rate: 12 })).toBe(true);
    expect(ok({ mode: 'blink' })).toBe(false);
    expect(ok({ rate: 13 })).toBe(false);
    expect(ok({ rate: 0.1 })).toBe(false);
    expect(ok({ width: 1 })).toBe(false);
  });

  it('spikes the brightness toward the colour in pulses spaced by the rate', () => {
    const { text } = fx({ mode: 'flash', rate: 2, color: '#ffffff' });
    const found = steps(text);
    const starts = pulses(text).map((p) => p.from);

    expect(found).toHaveLength(1);
    expect(found[0].y).toMatch(/^val\+\(235-val\)\*/);
    expect(found[0].u).toMatch(/^val\+\(128-val\)\*/);
    expect(starts).toHaveLength(4);
    expect(starts[1] - starts[0]).toBeCloseTo(0.5, 1);
    expect(starts[0]).toBeLessThan(0.05);
  });

  it('never fires more than 3 pulses in any second, however high the rate', () => {
    const starts = pulses(fx({ rate: 12, duration: 4, width: 0.8 }).text).map((p) => Math.round(p.from * FPS));

    expect(starts.length).toBeGreaterThan(8);
    expect(busiestSecond(starts)).toBeLessThanOrEqual(3);
  });

  it('keeps the cap across passes that run back to back', () => {
    const starts = pulses(fx({ rate: 3, duration: 1, repeat: 4, every: 1, width: 0.5 }).text).map((p) =>
      Math.round(p.from * FPS)
    );

    expect(starts.length).toBeGreaterThan(3);
    expect(busiestSecond(starts)).toBeLessThanOrEqual(3);
  });

  it('caps the strength of a pulse, whatever the intensity and the colour alpha', () => {
    const loud = steps(fx({ intensity: 1, color: '#ffffff@1' }).text);
    const quiet = steps(fx({ intensity: 1, color: '#ffffff@0.5' }).text);

    expect(amountOf(loud[0].y)).toBeLessThanOrEqual(0.3);
    expect(amountOf(quiet[0].y)).toBeCloseTo(amountOf(loud[0].y) / 2, 2);
    expect(amountOf(steps(fx({ intensity: 0.5 }).text)[0].y)).toBeCloseTo(amountOf(loud[0].y) / 2, 2);
  });

  it('pulses only inside each pass', () => {
    const windows = pulses(fx({ rate: 3, duration: 1, repeat: 2, every: 4 }).text);

    for (const w of windows) {
      const inFirst = w.from >= -0.02 && w.to <= 1.02;
      const inSecond = w.from >= 3.98 && w.to <= 5.02;

      expect(inFirst || inSecond, `${w.from}-${w.to}`).toBe(true);
    }
    expect(windows.some((w) => w.from > 3.9)).toBe(true);
  });

  it('dips irregularly toward black in flicker mode, deterministically from the seed', () => {
    const { text } = fx({ mode: 'flicker', rate: 3, duration: 6 });
    const starts = pulses(text).map((p) => p.from);
    const gaps = starts.slice(1).map((s, i) => Math.round((s - starts[i]) * FPS));

    expect(steps(text).every((step) => step.y.startsWith('val+(16-val)*'))).toBe(true);
    expect(new Set(gaps).size).toBeGreaterThan(1);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(10);
    expect(fx({ mode: 'flicker', duration: 6 }).text).toBe(fx({ mode: 'flicker', duration: 6 }).text);
    expect(fx({ mode: 'flicker', duration: 6 }, { seed: 5 }).text).not.toBe(
      fx({ mode: 'flicker', duration: 6 }, { seed: 6 }).text
    );
  });

  it('cycles red, green and blue tints in rgb mode, with the colour pushed in chroma', () => {
    const found = steps(fx({ mode: 'rgb', rate: 3, duration: 1 }).text);

    expect(found).toHaveLength(3);
    expect(new Set(found.map((step) => step.v)).size).toBe(3);
    // The chroma moves further than the luma: a tint, not a flash.
    expect(amountOf(found[0].u)).toBeGreaterThan(amountOf(found[0].y));
  });

  it('is absent under reduced motion, skipped without lutyuv and on a tiny target', () => {
    const reduced = fx({}, { energy: 0 });

    expect(reduced.filters).toEqual([]);
    expect(reduced.warnings).toEqual([]);
    expect(fx({}, { has: (f: string) => f !== 'lutyuv' }).warnings.join()).toContain('fx_skipped');
    expect(fx({ target: { x: 0, y: 0, w: 4, h: 200 } }).filters).toEqual([]);
  });

  it('warns above the photosensitivity cap', () => {
    const template = (rate: number) => ({
      sections: [{ name: 's', type: 'color_background', graphics: [{ type: 'fx', effect: 'strobe', rate }] }],
    });

    expect(samenessWarnings(template(3)).filter((w) => w.code === 'fx_strobe_rate')).toEqual([]);

    const [warning] = samenessWarnings(template(8)).filter((w) => w.code === 'fx_strobe_rate');

    expect(warning.path).toBe('sections[0].graphics[0]');
    expect(warning.message).toContain('3');
  });
});

describe.skipIf(!hasFfmpeg())('fx strobe render', () => {
  const W = 640;
  const H = 360;
  const SPEC = {
    base: `color=c=0x4070a0:s=${W}x${H}:r=${FPS}:d=2,drawbox=x=100:y=60:w=200:h=120:color=0xa04030:t=fill`,
    width: W,
    height: H,
    seconds: 2,
    dir: testBuildDir('fx-strobe'),
    name: 'plain',
  };
  const meanLuma = (frame: Buffer): number => frame.subarray(0, W * H).reduce((sum, v) => sum + v, 0) / (W * H);
  let plain: Buffer[] = [];
  let lit: Buffer[] = [];
  let litFrames: number[] = [];

  beforeAll(() => {
    plain = renderFrames(SPEC, null);
    lit = renderFrames(
      { ...SPEC, name: 'strobe' },
      fx({ mode: 'flash', rate: 12, width: 0.4, intensity: 1, color: '#ffffff' }, { scale: `${W}:${H}` })
    );
    litFrames = lit.flatMap((frame, i) => (meanLuma(frame) > meanLuma(plain[i]) + 1 ? [i] : []));
  }, 60000);

  it('brightens the pulse frames and leaves every other frame byte-identical, luma and chroma', () => {
    expect(lit).toHaveLength(plain.length);
    expect(litFrames.length).toBeGreaterThan(2);

    for (const [i, frame] of lit.entries()) {
      if (litFrames.includes(i)) continue;

      expect(frame.equals(plain[i]), `frame ${i}`).toBe(true);
    }
  });

  it('fires at most 3 pulses in any second even when asked for 12', () => {
    const starts = litFrames.filter((i) => !litFrames.includes(i - 1));

    expect(starts.length).toBeGreaterThanOrEqual(3);
    expect(busiestSecond(starts)).toBeLessThanOrEqual(3);
  });

  it('moves the luma by no more than the cap', () => {
    const [i] = litFrames;
    const delta = meanLuma(lit[i]) - meanLuma(plain[i]);

    expect(delta).toBeGreaterThan(5);
    expect(delta).toBeLessThanOrEqual(0.3 * 219 + 1);
  });
});
