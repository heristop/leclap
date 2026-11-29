import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { samenessWarnings } from '@/services/sameness-lint';
import { hasFfmpeg, lowerGraphic, lowerGraphics, renderFrames, type Lowered } from './fixtures/fx-test-kit';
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
    // The leading guard: nothing fires in the first third of a second of the section.
    expect(starts[0]).toBeGreaterThanOrEqual(1 / 3 - 0.05);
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
    const found = steps(fx({ mode: 'rgb', rate: 3, duration: 2 }).text);

    expect(found).toHaveLength(3);
    expect(new Set(found.map((step) => step.v)).size).toBe(3);
    // The chroma moves further than the luma: a tint, not a flash.
    expect(amountOf(found[0].u)).toBeGreaterThan(amountOf(found[0].y));
  });

  describe('one pulse train per section', () => {
    const stacked = (second: Record<string, unknown> = {}) =>
      lowerGraphics([
        { effect: 'strobe', rate: 3, duration: 2, at: 0 },
        { effect: 'strobe', rate: 3, duration: 2, at: 1 / 6, ...second },
      ])
        .map((lowered) => lowered.text)
        .join(';');

    it('keeps the 3-a-second cap across stacked strobes', () => {
      const starts = pulses(stacked()).map((p) => Math.round(p.from * FPS));

      expect(starts.length).toBeGreaterThan(3);
      expect(busiestSecond(starts)).toBeLessThanOrEqual(3);
    });

    it('never lets two pulses overlap, so the strength stays at one pulse', () => {
      const all = steps(stacked())
        .flatMap((step) => step.windows.map((w) => ({ ...w, amount: amountOf(step.y) })))
        .sort((a, b) => a.from - b.from);

      for (const [i, w] of all.slice(1).entries()) expect(w.from, `pulse ${i + 1}`).toBeGreaterThanOrEqual(all[i].to);
      expect(Math.max(...all.map((w) => w.amount))).toBeLessThanOrEqual(0.3);
    });

    it('is the same whichever strobe is lowered, and deterministic', () => {
      expect(stacked()).toBe(stacked());
      expect(stacked({ seed: 3 })).not.toBe('');
    });

    it('pushes a pulse placed at the section start past the guard', () => {
      const first = pulses(fx({ rate: 3, at: 0 }).text)[0];

      expect(first.from + 0.5 / FPS).toBeGreaterThanOrEqual(Math.ceil(FPS / 3) / FPS - 1e-6);
    });

    it('leaves a frame between the end of a pulse and the start of the next, even across touching passes', () => {
      const windows = pulses(fx({ rate: 3, duration: 1, repeat: 3, every: 1, width: 0.8 }).text);

      expect(windows.length).toBeGreaterThan(2);
      for (const [i, w] of windows.slice(1).entries()) {
        expect(w.from - windows[i].to).toBeGreaterThanOrEqual(1 / FPS - 1e-6);
      }
    });

    it('warns once when a section stacks strobes', () => {
      const template = (count: number) => ({
        sections: [
          {
            name: 's',
            type: 'color_background',
            graphics: Array.from({ length: count }, () => ({ type: 'fx', effect: 'strobe' })),
          },
        ],
      });

      expect(samenessWarnings(template(1)).filter((w) => w.code === 'fx_strobe_stacked')).toEqual([]);

      const found = samenessWarnings(template(2)).filter((w) => w.code === 'fx_strobe_stacked');

      expect(found).toHaveLength(1);
      expect(found[0].message).toContain('one');
    });
  });

  it('splits a long train into filters of at most 90 terms', () => {
    const { text } = fx({ rate: 3, duration: 12, repeat: 3, every: 12 });
    const enables = [...text.matchAll(/enable='([^']+)'/g)].map((m) => m[1]);

    expect(pulses(text).length).toBeGreaterThan(100);
    expect(enables.length).toBeGreaterThan(1);
    for (const enable of enables) expect(enable.split('+').length).toBeLessThanOrEqual(90);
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

describe.skipIf(!hasFfmpeg())('fx strobe render, long and across sections', () => {
  const W = 160;
  const H = 90;
  const base = (seconds: number) => `color=c=0x4070a0:s=${W}x${H}:r=${FPS}:d=${seconds}`;
  const dir = testBuildDir('fx-strobe-train');
  const meanLuma = (frame: Buffer): number => frame.subarray(0, W * H).reduce((sum, v) => sum + v, 0) / (W * H);
  const litStarts = (spec: { seconds: number; name: string }, lowered: Lowered, offset = 0): number[] => {
    const frames = renderFrames({ base: base(spec.seconds), width: W, height: H, dir, ...spec }, lowered);
    const plain = renderFrames(
      { base: base(spec.seconds), width: W, height: H, dir, ...spec, name: `${spec.name}-p` },
      null
    );
    const lit = frames.map((frame, i) => meanLuma(frame) > meanLuma(plain[i]) + 0.5);

    return lit.flatMap((on, i) => (on && !lit[i - 1] ? [i + offset] : []));
  };
  const options = { scale: `${W}:${H}` };

  it('renders three 12 s passes (more than 100 terms in one enable would fail)', () => {
    const lowered = fx({ rate: 3, duration: 12, repeat: 3, every: 12 }, options);

    expect(() => litStarts({ seconds: 36, name: 'long' }, lowered)).not.toThrow();
    expect(litStarts({ seconds: 36, name: 'long' }, lowered).length).toBeGreaterThan(100);
  }, 120000);

  it('keeps 3 a second across two sections that end and start with strobes', () => {
    const section = lowerGraphics([{ effect: 'strobe', rate: 12, duration: 2, at: 0 }], options)[0];
    const first = litStarts({ seconds: 2, name: 'a' }, section);
    const second = litStarts({ seconds: 2, name: 'b' }, section, 2 * FPS);

    expect(first.length).toBeGreaterThan(2);
    expect(second.length).toBeGreaterThan(2);
    expect(busiestSecond([...first, ...second])).toBeLessThanOrEqual(3);
  }, 60000);
});
