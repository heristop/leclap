import { beforeAll, describe, expect, it } from 'vitest';
import { FX_PRIMITIVES, FxGraphicSchema } from '@/schemas/fx.schemas';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { hasFfmpeg, lowerGraphic, lumaAt, renderFrames, type Lowered } from './fixtures/fx-test-kit';
import { testBuildDir } from './fixtures/build-dir';
import { ECHO_MAX_WINDOW, echoInPass, echoLook } from '@/editor/presets/fx-echo';
import type { FxContext } from '@/editor/presets/fx-kit';

// fx "echo": a ghost trail of the target's own picture. A `tmix` over the last `frames` frames of the region
// runs the whole window UNGATED (it is always fed, so a pass never averages in stale frames across a gap) and
// is laid over the plain picture only inside each pass.
//   trail: consecutive frames, the newest heaviest and each older one `decay` times the one after it: a smooth smear.
//   ghost: the same weights on every other frame, the frames between at 0: separated, semi-transparent copies.

const echo = (graphic: Record<string, unknown> = {}, options = {}): Lowered =>
  lowerGraphic({ effect: 'echo', duration: 0.5, ...graphic }, options);

const tmixOf = (text: string): { frames: number; weights: number[] } => {
  const match = /tmix=frames=(\d+):weights='([^']+)'/.exec(text);

  return { frames: Number(match?.[1]), weights: (match?.[2] ?? '').split(' ').map(Number) };
};

function filterTypes(lowered: Lowered): string[] {
  return lowered.filters
    .flatMap((filter) => filter.graph ?? [])
    .flatMap((chain) => chain.filters.map((filter) => filter.type));
}

describe('fx echo', () => {
  it('is a registered primitive with validated fields', () => {
    expect(FX_PRIMITIVES.echo).toBeDefined();
    expect(
      FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', frames: 5, decay: 0.7, mode: 'ghost' }).success
    ).toBe(true);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', frames: 1 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', frames: 9 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', frames: 3.5 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', decay: 1 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', decay: 0 }).success).toBe(false);
    expect(FxGraphicSchema.safeParse({ type: 'fx', effect: 'echo', mode: 'blur' }).success).toBe(false);
  });

  it('trail: weights the last `frames` frames oldest first, each older one `decay` times the next', () => {
    const { frames, weights } = tmixOf(echo({ frames: 4, decay: 0.5 }).text);

    expect(frames).toBe(4);
    expect(weights).toEqual([0.125, 0.25, 0.5, 1]);
  });

  it('ghost: the same weights on every other frame, the frames between at 0', () => {
    const { frames, weights } = tmixOf(echo({ frames: 3, decay: 0.5, mode: 'ghost' }).text);

    expect(frames).toBe(5);
    expect(weights).toEqual([0.25, 0, 0.5, 0, 1]);
  });

  it('scales the older frames by intensity and draws nothing at 0', () => {
    expect(tmixOf(echo({ frames: 3, decay: 0.5, intensity: 0.5 }).text).weights).toEqual([0.125, 0.25, 1]);
    expect(echo({ intensity: 0 }).filters).toEqual([]);
  });

  it('caps the window for cost, whatever the mode', () => {
    expect(ECHO_MAX_WINDOW).toBe(15);
    expect(tmixOf(echo({ frames: 8, mode: 'ghost' }).text).frames).toBe(ECHO_MAX_WINDOW);
    expect(tmixOf(echo({ frames: 8 }).text).frames).toBe(8);
  });

  it('defaults to a 4-frame trail with a decay of 0.6', () => {
    const look = echoLook({ graphic: {} } as unknown as FxContext<'echo'>);

    expect(look).toMatchObject({ frames: 4, decay: 0.6, mode: 'trail' });
    expect(look.weights).toHaveLength(4);
  });

  it('runs the tmix ungated: no enable on it, fed from before the first pass, the composite alone gated', () => {
    const { text } = echo({ frames: 4, repeat: 3, every: 0.9 }, { at: 0.5 });
    const tmixChain = text.split(';').find((chain) => chain.includes('tmix=')) ?? '';

    expect(tmixChain).not.toContain('enable=');
    expect(tmixChain).not.toContain('between(');
    // The tap starts frames - 1 frames before the first pass, so the first ghost already has its history.
    expect(text).toContain('trim=start=0.39999');
    // The overlay of the trail on the plain picture carries every pass: one mod() gate, not a tmix per pass.
    const gated = text.split(';').filter((chain) => chain.includes('enable='));

    expect(text.split('tmix=').length).toBe(2);
    expect(gated.some((chain) => chain.includes('overlay=') && chain.includes('mod('))).toBe(true);
  });

  it('starts the history at 0 for a pass in the first frames', () => {
    expect(echo({ frames: 8 }, { at: 0.1 }).text).toContain('trim=start=0,');
  });

  it('keeps the graph the same size however many passes repeat', () => {
    expect(echo({ repeat: 8, every: 0.6 }).text.split('tmix=').length).toBe(2);
    expect(echo({ repeat: 8, every: 0.6 }).text.length - echo().text.length).toBeLessThan(40);
  });

  it('lowers to device filters only and draws nothing from the seed', () => {
    const lowered = echo({ mode: 'ghost' });

    expect(filterTypes(lowered).length).toBeGreaterThan(0);
    for (const type of filterTypes(lowered)) expect(DEVICE_FILTERS.has(type), type).toBe(true);
    expect(echo({}, { seed: 5 }).text).toBe(echo({}, { seed: 6 }).text);
  });

  it('exposes the pass gate of the expression to the preview', () => {
    const pass = { at: 1, duration: 0.5, passes: 1, every: 0.5, end: 1.5 } as unknown as FxContext<'echo'>;
    const rhythm = { ...pass, passes: 2, every: 1, end: 2.5 } as FxContext<'echo'>;

    expect(echoInPass(pass, 0.9)).toBe(false);
    expect(echoInPass(pass, 1)).toBe(true);
    expect(echoInPass(pass, 1.49)).toBe(true);
    expect(echoInPass(pass, 1.5)).toBe(false);
    expect(echoInPass(rhythm, 1.7)).toBe(false);
    expect(echoInPass(rhythm, 2.2)).toBe(true);
    expect(echoInPass(rhythm, 2.5)).toBe(false);
  });

  it('is absent under reduced motion and skipped without tmix or overlay', () => {
    const reduced = echo({}, { energy: 0 });

    expect(reduced.filters).toEqual([]);
    expect(reduced.warnings).toEqual([]);

    for (const missing of ['tmix', 'overlay']) {
      const skipped = echo({}, { has: (f: string) => f !== missing });

      expect(skipped.filters, missing).toEqual([]);
      expect(skipped.warnings.join(), missing).toContain('fx_skipped');
    }
  });
});

describe.skipIf(!hasFfmpeg())('fx echo render', () => {
  const W = 640;
  const H = 360;
  const dir = testBuildDir('fx-echo');
  // A white square sweeping right at 10 px a frame (30 fps) on black: a trail leaves light behind it.
  const BOX = `color=c=black:s=${W}x${H}:r=30:d=2,format=yuv420p,geq=lum='if(between(X,10*N,10*N+59)*between(Y,140,199),235,16)':cb=128:cr=128`;
  const SPEC = { base: BOX, width: W, height: H, seconds: 2, dir, name: 'box' };
  const lowered = echo({ frames: 5, decay: 0.8, repeat: 2, every: 1, duration: 0.5 }, { scale: `${W}:${H}`, at: 0.5 });
  let frames: Buffer[] = [];
  let plain: Buffer[] = [];

  beforeAll(() => {
    frames = renderFrames(SPEC, lowered);
    plain = renderFrames(SPEC, null);
  }, 90000);

  it('leaves light behind the moving square in a pass, which the plain picture does not have', () => {
    // Frame 20 is inside pass 1 (0.5-1.0 s). The square's left edge is at x = 200: behind it (x 170) the plain
    // picture is black, the echo holds the ghosts of the last frames.
    expect(lumaAt(plain[20], W, 170, 170)).toBe(16);
    expect(lumaAt(frames[20], W, 170, 170)).toBeGreaterThan(40);
    expect(frames[20].equals(plain[20])).toBe(false);
    // Ahead of the square nothing is added.
    expect(lumaAt(frames[20], W, 290, 170)).toBe(lumaAt(plain[20], W, 290, 170));
  });

  it('leaves the rest and gap frames byte-identical to the picture', () => {
    // Pass 1 runs 0.5-1.0 s (frames 15-29), pass 2 1.5-2.0 s (frames 45-59): the rest is before, between, after.
    for (const n of [0, 7, 14, 30, 38, 44]) expect(frames[n].equals(plain[n]), `frame ${n}`).toBe(true);
    for (const n of [15, 25, 29, 45, 55]) expect(frames[n].equals(plain[n]), `pass frame ${n}`).toBe(false);
  });

  it('feeds the tmix across the gap: a pass starts from the real previous frames, not the end of the last pass', () => {
    // A flat picture whose luma ramps with time, so each frame in a pass is the weighted mean of the real last frames.
    const base = `color=c=gray:s=${W}x${H}:r=30:d=2,format=yuv420p,geq=lum='16+T*100':cb=128:cr=128`;
    const lowered = echo({ frames: 4, decay: 0.95, repeat: 2, every: 1 }, { scale: `${W}:${H}`, at: 0.5 });
    const ramp = renderFrames({ ...SPEC, base, name: 'ramp' }, lowered);
    const level = (i: number): number => 16 + (100 * i) / 30;
    const weights = [1, 0.95, 0.95 ** 2, 0.95 ** 3];
    const mean = (n: number): number =>
      weights.reduce((sum, weight, k) => sum + weight * level(n - k), 0) / weights.reduce((a, b) => a + b, 0);

    // Frame 45 is the first of pass 2 (1.5 s); 15 the first of pass 1. Frames 42-44 sit in the gap.
    for (const n of [15, 45, 46]) {
      expect(Math.abs(lumaAt(ramp[n], W, 100, 100) - mean(n)), `frame ${n}`).toBeLessThan(2);
    }
  });

  it('keeps the history aligned when the feed starts off the decimal grid (7 frames before 1.0 s = 23/30)', () => {
    // 23/30 does not print exactly: a trim start rounded up would drop frame 23 and shift the whole trail a frame.
    const base = `color=c=gray:s=${W}x${H}:r=30:d=2,format=yuv420p,geq=lum='16+T*100':cb=128:cr=128`;
    const lowered = echo({ frames: 8, decay: 0.95, duration: 0.5 }, { scale: `${W}:${H}`, at: 1 });
    const ramp = renderFrames({ ...SPEC, base, name: 'offgrid' }, lowered);
    const level = (i: number): number => 16 + (100 * i) / 30;
    const weights = Array.from({ length: 8 }, (_, k) => 0.95 ** k);
    const mean = (n: number): number =>
      weights.reduce((sum, weight, k) => sum + weight * level(n - k), 0) / weights.reduce((a, b) => a + b, 0);

    for (const n of [30, 31, 40]) {
      expect(Math.abs(lumaAt(ramp[n], W, 100, 100) - mean(n)), `frame ${n}`).toBeLessThan(1.2);
    }
  });

  it('renders a pass that starts inside the history (at < lead) deterministically', () => {
    const base = `testsrc2=s=${W}x${H}:r=30:d=1`;
    const spec = { base, width: W, height: H, seconds: 1, dir, name: 'early' };
    const lowered = echo({ frames: 8, duration: 0.5 }, { scale: `${W}:${H}`, at: 0.1 });
    const [a, b] = [renderFrames(spec, lowered), renderFrames(spec, lowered)];

    expect(a).toHaveLength(30);
    for (let n = 0; n < a.length; n++) expect(a[n].equals(b[n]), `frame ${n}`).toBe(true);
    expect(a[2].equals(renderFrames(spec, null)[2])).toBe(true);
  });

  it('ghost reaches twice as far back as trail for the same frames, separated by the frames in between', () => {
    const at = { scale: `${W}:${H}`, at: 0.5 };
    const ghost = renderFrames(SPEC, echo({ frames: 3, decay: 0.9, mode: 'ghost' }, at));
    const trail = renderFrames(SPEC, echo({ frames: 3, decay: 0.9, mode: 'trail' }, at));

    // Frame 20: the square spans x 200-259. A trail of 3 frames reaches back to x 180; a ghost of 3 to x 160.
    expect(lumaAt(trail[20], W, 165, 170)).toBe(16);
    expect(lumaAt(ghost[20], W, 165, 170)).toBeGreaterThan(40);
    expect(lumaAt(ghost[20], W, 165, 170)).toBeLessThan(lumaAt(ghost[20], W, 225, 170));
  });
});
