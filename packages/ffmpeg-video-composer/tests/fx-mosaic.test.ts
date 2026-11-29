import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';

// fx "mosaic": the target's pixels collapse into square blocks, resolving to sharp, pixelating, or held.

const fx = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'mosaic', duration: 0.5, ...graphic }, options);

interface Step {
  size: number;
  from: number;
  to: number;
}

// One chain = a downscale to ceil(side / size) (area), an upscale by size (neighbor), a crop back, an overlay whose
// enable is the sum of that size's windows. Each window is one step, sorted by time.
function steps(text: string): Step[] {
  const pattern =
    /scale=(\d+):(\d+):flags=area,scale=(\d+):(\d+):flags=neighbor,crop=\d+:\d+:0:0[^;]*;[^;]*overlay=0:0:enable='([^']*)'/g;

  return [...text.matchAll(pattern)]
    .flatMap((m) =>
      [...m[5].matchAll(/between\(t,([\d.]+),([\d.]+)\)/g)].map((w) => ({
        size: Number(m[3]) / Number(m[1]),
        from: Number(w[1]),
        to: Number(w[2]),
      }))
    )
    .sort((a, b) => a.from - b.from);
}

describe('fx mosaic', () => {
  it('is a registered primitive with validated fields', () => {
    expect(FX_PRIMITIVES.mosaic).toBeDefined();
    expect(
      FxGraphicSchema.safeParse({ type: 'fx', effect: 'mosaic', block: 0.1, mode: 'hold', steps: 6 }).success
    ).toBe(true);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'mosaic', block: 0.9 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'mosaic', mode: 'melt' }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'mosaic', steps: 40 }).success).toBe(false);
  });

  it('resolves from big blocks to sharp: nearest-neighbour upscales of an area downscale of a tap', () => {
    const { text } = fx({ block: 0.1, mode: 'resolve', steps: 5 });
    const runs = steps(text);

    expect(text).toContain('[fx0_tap]trim=start=0.3');
    // 10 % of the 720 px short side.
    expect(runs[0].size).toBe(72);
    expect(runs[0].from).toBeLessThan(0.3);

    for (const [i, run] of runs.entries()) {
      expect(run.size, `step ${i}`).toBeGreaterThanOrEqual(2);
      if (i > 0) expect(run.size, `step ${i}`).toBeLessThan(runs[i - 1].size);
      if (i > 0) expect(run.from, `step ${i}`).toBeCloseTo(runs[i - 1].to, 5);
    }

    expect(runs.length).toBeGreaterThan(2);
    // The last blocks give way to the sharp picture before the window closes.
    expect(runs.at(-1)!.to).toBeLessThan(0.8);
  });

  it('bounds the step count by `steps`', () => {
    expect(steps(fx({ block: 0.2, steps: 4, duration: 2 }).text).length).toBeGreaterThan(1);
    expect(steps(fx({ block: 0.2, steps: 4, duration: 2 }).text).length).toBeLessThanOrEqual(4);
    expect(steps(fx({ block: 0.2, duration: 2 }).text).length).toBeLessThanOrEqual(8);
  });

  it('pixelates the other way, then holds the full blocks to the end of the pass', () => {
    const runs = steps(fx({ block: 0.1, mode: 'pixelate', steps: 5 }).text);

    expect(runs.length).toBeGreaterThan(2);

    for (const [i, run] of runs.entries()) {
      if (i > 0) expect(run.size, `step ${i}`).toBeGreaterThan(runs[i - 1].size);
    }

    expect(runs.at(-1)!.size).toBe(72);
    expect(runs.at(-1)!.to).toBeGreaterThan(0.75);
  });

  it('holds one block size over the whole window as a redaction box', () => {
    const runs = steps(fx({ block: 0.05, mode: 'hold', target: { x: 100, y: 100, w: 300, h: 200 } }).text);

    expect(runs).toHaveLength(1);
    // 5 % of the 200 px short side.
    expect(runs[0].size).toBe(10);
    expect(runs[0].from).toBeLessThan(0.3);
    expect(runs[0].to).toBeGreaterThan(0.7);
  });

  it('scales the blocks with intensity and never goes under 2 px', () => {
    expect(steps(fx({ block: 0.1, mode: 'hold', intensity: 0.5 }).text)[0].size).toBe(36);

    const tiny = { block: 0.005, mode: 'hold', intensity: 0.1 };

    expect(FxGraphicSchema.parse({ type: 'fx', effect: 'mosaic', ...tiny })).toBeDefined();
    expect(steps(fx(tiny).text)[0].size).toBe(2);
  });

  it('resolves again on every pass', () => {
    const runs = steps(fx({ block: 0.1, steps: 4, repeat: 2, every: 1 }).text);
    const peaks = runs.filter((run) => run.size === 72);

    expect(peaks).toHaveLength(2);
    expect(peaks[1].from - peaks[0].from).toBeCloseTo(1, 5);
  });

  it('never bridges the gap between two passes when one ends on the size the next starts with', () => {
    // A 2 px peak with 2 steps: every pass starts and ends on the one surviving size (the 1 px level is dropped).
    const graphic = { block: 0.005, intensity: 0.5, mode: 'pixelate', steps: 2, repeat: 3, every: 1 };

    expect(FxGraphicSchema.parse({ type: 'fx', effect: 'mosaic', duration: 0.5, ...graphic })).toBeDefined();

    const runs = steps(fx(graphic).text);

    for (const run of runs) {
      // Passes start at 0.3 s (see the tap trim) and repeat every second.
      const pass = Math.round(run.from - 0.3) + 0.3;

      expect(run.size).toBe(2);
      expect(run.from, 'window start').toBeGreaterThanOrEqual(pass - 0.05);
      expect(run.to, 'window end').toBeLessThanOrEqual(pass + 0.5 + 0.05);
    }

    expect(runs).toHaveLength(3);
  });

  it('works in 4:4:4 so colour has the luma block resolution', () => {
    const { text } = fx({ block: 0.1, mode: 'hold' });

    expect(text).toContain('format=yuv444p');
    expect(text.indexOf('format=yuv444p')).toBeLessThan(text.indexOf('flags=area'));
  });

  it('builds one pixelation per distinct size, however many passes repeat', () => {
    const { text } = fx({ block: 0.1, steps: 6, repeat: 8, every: 1 });
    const sizes = new Set(steps(text).map((run) => run.size));

    expect(text.split('flags=area').length - 1).toBe(sizes.size);
    expect(sizes.size).toBeLessThanOrEqual(7);
    expect(steps(text).length).toBeGreaterThan(sizes.size);
    expect(text).toMatch(/enable='between\([^']*\)\+between\(/);
  });

  it('derives its block from the seed when untuned', () => {
    const { text } = fx();

    expect(steps(text).length).toBeGreaterThan(0);
    expect(fx().text).toBe(text);
    expect(fx({}, { seed: 5 }).text).not.toBe(fx({}, { seed: 6 }).text);
  });

  it('under reduced motion drops the animated modes and keeps a held redaction, still', () => {
    expect(fx({ mode: 'resolve' }, { energy: 0 }).filters).toEqual([]);
    expect(steps(fx({ mode: 'hold', block: 0.1 }, { energy: 0 }).text)).toHaveLength(1);

    const pixelate = steps(fx({ mode: 'pixelate', block: 0.1 }, { energy: 0 }).text);

    expect(pixelate).toHaveLength(1);
    expect(pixelate[0].size).toBe(72);
  });

  it('is skipped without scale', () => {
    const missing = fx({}, { has: (f: string) => f !== 'scale' });

    expect(missing.filters).toEqual([]);
    expect(missing.warnings.join()).toContain('fx_skipped');
  });
});

describe.skipIf(!hasFfmpeg())('fx mosaic render', () => {
  const W = 640;
  const H = 360;
  // A horizontal ramp (every column its own luma) so a block shows as equal neighbours.
  const RAMP = `nullsrc=s=${W}x${H}:r=30:d=1,geq=lum='16+X':cb=128:cr=128`;
  const SPEC = { base: RAMP, width: W, height: H, seconds: 1, dir: testBuildDir('fx-mosaic'), name: 'ramp' };
  let frames: Buffer[] = [];

  beforeAll(() => {
    frames = renderFrames(SPEC, fx({ block: 0.2, mode: 'resolve', duration: 0.5 }, { scale: `${W}:${H}`, at: 0.2 }));
  }, 60000);

  it('flattens neighbouring pixels into one block at the start, and restores them once resolved', () => {
    const pair = (frame: Buffer): [number, number] => [lumaAt(frame, W, 10, 100), lumaAt(frame, W, 11, 100)];

    // Before the effect and after its window: the ramp, every column distinct.
    expect(pair(frames[3])[0]).not.toBe(pair(frames[3])[1]);
    expect(pair(frames[7])[0]).toBe(pair(frames[7])[1]);
    expect(pair(frames[28])[0]).not.toBe(pair(frames[28])[1]);
  });
});

describe.skipIf(!hasFfmpeg())('fx mosaic blocks cover their own pixels', () => {
  // 102 and 110 are not multiples of the 50 px block: the last block is a 2 px column and a 10 px row.
  const W = 102;
  const H = 110;
  const RAMP = `nullsrc=s=${W}x${H}:r=30:d=1,geq=lum='16+X':cb=128:cr=128`;
  const SPEC = { base: RAMP, width: W, height: H, seconds: 1, dir: testBuildDir('fx-mosaic'), name: 'edge' };
  const graphic = { block: 0.49, duration: 0.5 };
  const options = { scale: `${W}:${H}`, at: 0.2 };
  const mean = (from: number, to: number): number => 16 + (from + to - 1) / 2;

  // [from, to) columns of each block and a probe column inside it (the right edge is x = W - 1).
  const blocks: [number, number, number][] = [
    [0, 50, 25],
    [50, 100, 75],
    [100, 102, 101],
  ];

  it('holds each block at the mean of the source pixels under it, right edge included', () => {
    const frame = renderFrames(SPEC, fx({ ...graphic, mode: 'hold' }, options))[10];

    for (const [from, to, x] of blocks) {
      expect(Math.abs(lumaAt(frame, W, x, 30) - mean(from, to)), `block [${from},${to})`).toBeLessThanOrEqual(3);
    }
  }, 60000);

  it('pixelates to the same blocks once the ramp is over', () => {
    const frame = renderFrames(SPEC, fx({ ...graphic, mode: 'pixelate' }, options))[14];

    for (const [from, to, x] of blocks) {
      expect(Math.abs(lumaAt(frame, W, x, 30) - mean(from, to)), `block [${from},${to})`).toBeLessThanOrEqual(3);
    }
  }, 60000);
});
