import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { GradeSchema } from '@/schemas/effects.schemas';
import { gradeToFilters, lookToFilters } from '@/editor/presets/looks';
import { compileGlobalDecorations, mergeBackgroundSugar, type SugarContext } from '@/editor/presets/registry';
import { applyFilterCompat, engineCapabilities } from '@/editor/utils/filter-compat';
import { CAPABILITY_FEATURES, FEATURE_FILTERS } from '@/core/capabilities';
import { templateFeatureUses } from '@/services/capability-validation';
import FilterManager from '@/editor/managers/FilterManager';
import { hasFfmpeg } from './fixtures/fx-test-kit';
import type { Filter } from '@/core/types';

// grade.denoise (atadenoise, a temporal denoiser, then two edge-preserving bilateral passes, luma and chroma: hqdn3d
// is GPL-only) and grade.sharpen (unsharp, luma only).

const W = 320;
const H = 180;

function chain(grade: Record<string, unknown>): string {
  const filters = gradeToFilters(grade as never).map((filter) => `${filter.type}=${String(filter.value ?? '')}`);

  return filters.join(',');
}

describe('grade.denoise / grade.sharpen schema', () => {
  it('accepts 0..1 and refuses the rest', () => {
    expect(GradeSchema.safeParse({ denoise: 0.5, sharpen: 1 }).success).toBe(true);
    expect(GradeSchema.safeParse({ denoise: 0, sharpen: 0 }).success).toBe(true);
    expect(GradeSchema.safeParse({ denoise: 1.1 }).success).toBe(false);
    expect(GradeSchema.safeParse({ sharpen: -0.1 }).success).toBe(false);
  });
});

describe('grade.denoise / grade.sharpen lowering', () => {
  it('emits nothing at 0 or when absent', () => {
    expect(gradeToFilters({ denoise: 0, sharpen: 0 } as never)).toEqual([]);
    expect(gradeToFilters({ contrast: 1.1 } as never).map((f) => f.type)).toEqual(['eq']);
  });

  it('denoises with atadenoise then a luma and a chroma bilateral pass, scaling with the strength', () => {
    const types = gradeToFilters({ denoise: 0.5 } as never).map((f) => f.type);
    const [, luma, chroma] = gradeToFilters({ denoise: 0.8 } as never).map((f) => String(f.value));
    const light = gradeToFilters({ denoise: 0.25 } as never).map((f) => String(f.value));
    const num = (text: string, key: string): number => Number(new RegExp(`(?:^|:)${key}=([\\d.]+)`).exec(text)?.[1]);

    expect(types).toEqual(['atadenoise', 'bilateral', 'bilateral']);
    expect(luma).toMatch(/(^|:)planes=1(:|$)/);
    expect(chroma).toMatch(/(^|:)planes=6(:|$)/);
    // chroma noise is the worst on a phone: it is denoised harder than luma
    expect(num(chroma, 'sigmaS')).toBeGreaterThan(num(luma, 'sigmaS'));
    expect(num(chroma, 'sigmaR')).toBeGreaterThan(num(luma, 'sigmaR'));
    expect(num(luma, 'sigmaR')).toBeGreaterThan(num(light[1], 'sigmaR'));
    expect(num(luma, 'sigmaS')).toBeGreaterThan(num(light[1], 'sigmaS'));
  });

  it('denoises with atadenoise, scaling the thresholds and window with the strength', () => {
    const light = String(gradeToFilters({ denoise: 0.25 } as never)[0].value);
    const strong = String(gradeToFilters({ denoise: 1 } as never)[0].value);
    const num = (text: string, key: string): number => Number(new RegExp(`(?:^|:)${key}=([\\d.]+)`).exec(text)?.[1]);

    expect(gradeToFilters({ denoise: 0.5 } as never)[0].type).toBe('atadenoise');
    expect(num(strong, '0a')).toBeGreaterThan(num(light, '0a'));
    expect(num(strong, 's')).toBeGreaterThan(num(light, 's'));
    expect(num(strong, 's') % 2).toBe(1);
    // device-safe window: the frames held in memory stay bounded (7: the spatial passes carry the strength,
    // a longer window only smears motion and ghosts more frames after a cut)
    expect(num(strong, 's')).toBeLessThanOrEqual(7);
  });

  it('sharpens luma only with unsharp, with a halo-safe amount', () => {
    const [filter] = gradeToFilters({ sharpen: 1 } as never);
    const value = String(filter.value);

    expect(filter.type).toBe('unsharp');
    expect(value).toMatch(/(^|:)ca=0(:|$)/);
    expect(Number(/la=([\d.]+)/.exec(value)?.[1])).toBeLessThanOrEqual(1.2);
    expect(Number(/la=([\d.]+)/.exec(gradeToFilters({ sharpen: 0.3 } as never)[0].value as string)?.[1])).toBeLessThan(
      Number(/la=([\d.]+)/.exec(value)?.[1])
    );
  });

  it('puts denoise first and sharpen after the colour work, before blur and grain', () => {
    const types = gradeToFilters({
      grain: 0.5,
      blur: 1,
      sharpen: 0.5,
      contrast: 1.1,
      denoise: 0.5,
      hue: 10,
    } as never).map((f) => f.type);

    expect(types[0]).toBe('atadenoise');
    expect(types.indexOf('unsharp')).toBeGreaterThan(types.indexOf('hue'));
    expect(types.indexOf('unsharp')).toBeLessThan(types.indexOf('gblur'));
    expect(types.indexOf('unsharp')).toBeLessThan(types.indexOf('noise'));
    expect(types.indexOf('atadenoise')).toBeLessThan(types.indexOf('unsharp'));
    // the spatial passes are part of the denoise: they too run before any colour step
    expect(types.lastIndexOf('bilateral')).toBeLessThan(types.indexOf('hue'));
  });
});

describe('denoise and sharpen edge cases', () => {
  const value = (filter: Filter | undefined, key: string): number =>
    Number(new RegExp(`(?:^|:)${key}=([\\d.]+)`).exec(String(filter?.value))?.[1]);

  it('ramps the denoise thresholds smoothly from 0 instead of jumping to the FFmpeg default', () => {
    const tiny = gradeToFilters({ denoise: 0.01 } as never)[0];
    const half = gradeToFilters({ denoise: 0.5 } as never)[0];
    const full = gradeToFilters({ denoise: 1 } as never)[0];

    // FFmpeg's own default threshold A is 0.02; a barely-on slider must stay far below it
    expect(value(tiny, '0a')).toBeLessThan(0.005);
    expect(value(half, '0a')).toBeCloseTo(value(full, '0a') / 2, 3);
    expect(value(full, '0a')).toBeLessThanOrEqual(0.05);
  });

  it('skips unsharp when the amount rounds to a no-op', () => {
    expect(gradeToFilters({ sharpen: 0.002 } as never)).toEqual([]);
    expect(gradeToFilters({ sharpen: 0.02 } as never).map((f) => f.type)).toEqual(['unsharp']);
  });
});

describe('denoise runs before every colour step, at every level', () => {
  const types = (filters: Filter[]): string[] => filters.map((f) => f.type);
  const ctx: SugarContext = { duration: 5, scale: '1280:720', fps: 30, isVideo: true };
  const colour = ['lut3d', 'curves', 'colorbalance', 'eq', 'hue'];

  function expectDenoiseFirst(list: string[]): void {
    const denoise = list.indexOf('atadenoise');
    const firstColour = Math.min(...colour.map((type) => (list.includes(type) ? list.indexOf(type) : Infinity)));

    expect(denoise).toBeGreaterThanOrEqual(0);
    expect(firstColour).not.toBe(Infinity);
    expect(denoise).toBeLessThan(firstColour);
  }

  it('global look + global grade with denoise', () => {
    const { background } = compileGlobalDecorations(
      { look: 'teal-orange', grade: { denoise: 0.5, contrast: 1.1 } } as never,
      { name: 's', type: 'video' } as never,
      ctx
    );

    expectDenoiseFirst(types(background));
  });

  it('section look + global grade with denoise', () => {
    const sectionLook = lookToFilters('teal-orange');
    const { background } = compileGlobalDecorations(
      { grade: { denoise: 0.5, contrast: 1.1 } } as never,
      { name: 's', type: 'video', look: 'teal-orange' } as never,
      ctx
    );

    expectDenoiseFirst(types(mergeBackgroundSugar(sectionLook, background)));
  });

  it('a section grade plus a global grade keeps one denoise ahead of both colour chains', () => {
    const sectionGrade = gradeToFilters({ contrast: 1.2 } as never);
    const { background } = compileGlobalDecorations(
      { grade: { denoise: 0.5, saturation: 1.2 } } as never,
      { name: 's', type: 'video' } as never,
      ctx
    );

    expectDenoiseFirst(types(mergeBackgroundSugar(sectionGrade, background)));
  });

  it('leaves the order of everything else alone', () => {
    const merged = mergeBackgroundSugar(
      [{ type: 'a' }, { type: 'atadenoise', value: 's=5' }, { type: 'b' }],
      [{ type: 'c' }]
    );

    expect(types(merged)).toEqual(['atadenoise', 'a', 'b', 'c']);
  });

  it('does not denoise stills or colour cards from the global grade', () => {
    const global = { grade: { denoise: 0.5, contrast: 1.1 } } as never;
    const still = compileGlobalDecorations(global, { name: 's', type: 'image' } as never, { ...ctx, isVideo: false });
    const video = compileGlobalDecorations(global, { name: 's', type: 'video' } as never, ctx);

    expect(types(still.background)).toEqual(['eq']);
    expect(types(video.background)).toContain('atadenoise');
  });
});

describe('probed features', () => {
  it('atadenoise, bilateral and unsharp are probed features backed by their filters', () => {
    expect(CAPABILITY_FEATURES).toContain('bilateral');
    expect(FEATURE_FILTERS.bilateral).toEqual(['bilateral']);
    expect(CAPABILITY_FEATURES).toContain('atadenoise');
    expect(CAPABILITY_FEATURES).toContain('unsharp');
    expect(FEATURE_FILTERS.atadenoise).toEqual(['atadenoise']);
    expect(FEATURE_FILTERS.unsharp).toEqual(['unsharp']);
  });

  it('a grade using them is reported as a feature use', () => {
    const uses = templateFeatureUses({
      sections: [{ name: 'a', type: 'color_background', grade: { denoise: 0.5, sharpen: 0.5 } }],
    });

    expect(uses.map((use) => use.feature).sort()).toEqual(['atadenoise', 'bilateral', 'unsharp']);
  });

  it('a build without them drops the filter with a warning and no emission', () => {
    const caps = engineCapabilities({}, { fribidi: false, harfbuzz: false, missingFilters: new Set(['atadenoise']) });

    expect(applyFilterCompat({ type: 'atadenoise', value: 's=5' }, caps)).toBeNull();
    expect(applyFilterCompat({ type: 'unsharp', value: 'la=1' }, caps)).not.toBeNull();

    const missing = (...names: string[]) => ({ fribidi: false, harfbuzz: false, missingFilters: new Set(names) });
    const build = (names: string[]) => {
      const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
      const formatters = { formatMultipleTypesValue: (f: Filter) => `${f.type}=${String(f.value)}` };
      const project = { config: { codecConfig: { videoCodec: 'h264' } }, engineFeatures: missing(...names) };
      const segment = { currentSection: { name: 'clip' } };
      const manager = new FilterManager(
        { descriptor: {} } as never,
        formatters as never,
        segment as never,
        project as never,
        logger as never
      );

      return { manager, logger };
    };
    const { manager, logger } = build(['atadenoise']);
    const out = manager.addFilter({ type: 'atadenoise', value: 's=5' });
    const spatial = build(['bilateral']);

    // each pass degrades on its own: without bilateral the temporal pass still runs, and the other way round
    expect(spatial.manager.addFilter({ type: 'bilateral', value: 'sigmaS=2:planes=1' })).toBe('null');
    expect(spatial.manager.addFilter({ type: 'atadenoise', value: 's=5' })).toBe('atadenoise=s=5');
    expect(spatial.logger.warn).toHaveBeenCalledWith(expect.stringContaining('dropped unavailable filter "bilateral"'));
    expect(manager.addFilter({ type: 'bilateral', value: 'sigmaS=2:planes=1' })).toBe('bilateral=sigmaS=2:planes=1');

    expect(manager.addFilter({ type: 'unsharp', value: 'la=1' })).toBe('unsharp=la=1');
    expect(out).toBe('null');
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('dropped unavailable filter "atadenoise"'));
  });
});

// ---- real renders ------------------------------------------------------------------------------------------

const ffmpeg = hasFfmpeg();

/** Gray frames (luma only) of `source` through the grade's filters. */
function lumaFrames(source: string, grade: Record<string, unknown>, seconds = 1): Buffer[] {
  const grading = chain(grade);
  const vf = [source, 'format=yuv420p', grading, 'format=gray'].filter((part) => part !== '').join(',');
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', vf, '-t', String(seconds), '-f', 'rawvideo', '-'],
    {
      maxBuffer: 1 << 28,
    }
  );

  return Array.from({ length: Math.floor(raw.length / (W * H)) }, (_, i) => raw.subarray(i * W * H, (i + 1) * W * H));
}

function stats(frames: Buffer[], x0: number, x1: number, y0 = 20, y1 = H - 20): { mean: number; variance: number } {
  const values: number[] = [];

  for (const frame of frames) {
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) values.push(frame[y * W + x]);
  }

  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length;

  return { mean, variance };
}

/** Raw yuv420p frames of `source` through the grade's filters. */
function yuvFrames(source: string, grade: Record<string, unknown>, seconds = 1.2): Buffer[] {
  const vf = [source, 'format=yuv420p', chain(grade)].filter((part) => part !== '').join(',');
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', vf, '-t', String(seconds), '-pix_fmt', 'yuv420p', '-f', 'rawvideo', '-'],
    { maxBuffer: 1 << 28 }
  );
  const size = (W * H * 3) / 2;

  return Array.from({ length: Math.floor(raw.length / size) }, (_, i) => raw.subarray(i * size, (i + 1) * size));
}

/** Standard deviation of the luma and of the two chroma planes together, over the frames after the warm-up. */
function planeSigmas(frames: Buffer[], skip = 8): { luma: number; chroma: number } {
  const sigma = (from: number, to: number): number => {
    const values: number[] = [];

    for (const frame of frames.slice(skip)) for (let i = from; i < to; i++) values.push(frame[i]);

    const mean = values.reduce((a, b) => a + b, 0) / values.length;

    return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
  };

  return { luma: sigma(0, W * H), chroma: sigma(W * H, (W * H * 3) / 2) };
}

// A hard vertical step (dark left, light right) under temporally random noise.
const NOISY_STEP = `color=c=0x303030:s=${W}x${H}:r=25,drawbox=x=${W / 2}:y=0:w=${W / 2}:h=${H}:c=0xc0c0c0:t=fill,noise=alls=10:allf=t`;
const SHARP_STEP = `color=c=0x606060:s=${W}x${H}:r=25,drawbox=x=${W / 2}:y=0:w=${W / 2}:h=${H}:c=0xa0a0a0:t=fill`;
const FLAT_CARD = `color=c=0x808080:s=${W}x${H}:r=25`;

describe.runIf(ffmpeg)('real renders', () => {
  it('denoise cuts the variance of a noisy source and keeps the edge', () => {
    const before = lumaFrames(NOISY_STEP, {}, 1.2).slice(8);
    const after = lumaFrames(NOISY_STEP, { denoise: 1 }, 1.2).slice(8);
    const flatBefore = stats(before, 20, 120);
    const flatAfter = stats(after, 20, 120);
    const stepBefore = stats(before, W / 2 + 20, W - 20).mean - stats(before, 20, W / 2 - 20).mean;
    const stepAfter = stats(after, W / 2 + 20, W - 20).mean - stats(after, 20, W / 2 - 20).mean;

    expect(flatAfter.variance).toBeLessThan(flatBefore.variance * 0.6);
    // the step survives: the two sides stay as far apart as before
    expect(stepAfter).toBeGreaterThan(stepBefore * 0.95);

    // and the transition is still one pixel wide: the pixels either side of the step keep their sides
    const frame = after.at(-1) as Buffer;
    const row = (x: number): number => frame[90 * W + x];

    expect(row(W / 2 + 3) - row(W / 2 - 4)).toBeGreaterThan(stepBefore * 0.8);
  });

  // The grainy low-light clip of the footage-cleanup sample (noise on all planes, ~10 levels) and a milder phone
  // one (~5 levels): at 0.8 the grain must visibly drop, not merely move, on both.
  it.each([
    ['grainy low-light', 38],
    ['phone low-light', 18],
  ])('denoise 0.8 visibly cuts the grain of a %s clip', (_name, amount) => {
    const noisy = `color=c=0x707070:s=${W}x${H}:r=25,noise=alls=${amount}:allf=t+u:all_seed=5`;
    const before = planeSigmas(yuvFrames(noisy, {}));
    const after = planeSigmas(yuvFrames(noisy, { denoise: 0.8 }));

    expect(after.luma).toBeLessThan(before.luma * 0.6);
    expect(after.chroma).toBeLessThan(before.chroma * 0.4);
  });

  it('a cut between two noisy clips 32 levels apart is not ghosted at denoise 1', () => {
    const noisy = (level: string): string =>
      `color=c=0x${level}${level}${level}:s=${W}x${H}:r=25:d=0.6,noise=alls=18:allf=t+u:all_seed=5`;
    const cut = `${noisy('30')}[a];${noisy('50')}[b];[a][b]concat=n=2:v=1`;
    const mean = (frame: Buffer): number => {
      let sum = 0;

      for (let i = 0; i < W * H; i++) sum += frame[i];

      return sum / (W * H);
    };
    const plain = yuvFrames(cut, {}, 1.2).map(mean);
    const denoised = yuvFrames(cut, { denoise: 1 }, 1.2).map(mean);

    // every frame of both clips keeps its own level: not one frame blends the other side of the cut
    for (const [i, level] of denoised.entries()) expect(Math.abs(level - plain[i]), `frame ${i}`).toBeLessThan(1.5);
  });

  it('sharpen raises edge contrast', () => {
    const plain = lumaFrames(SHARP_STEP, {}, 0.2)[2];
    const sharp = lumaFrames(SHARP_STEP, { sharpen: 1 }, 0.2)[2];
    const peak = (frame: Buffer): number =>
      Math.max(...Array.from({ length: 12 }, (_, i) => frame[90 * W + W / 2 + i]));
    const edge = (frame: Buffer): number => Math.abs(frame[90 * W + W / 2] - frame[90 * W + W / 2 - 1]);

    // overshoot past the light side = more local contrast at the edge
    expect(peak(sharp)).toBeGreaterThan(peak(plain) + 4);
    expect(edge(sharp)).toBeGreaterThanOrEqual(edge(plain));
    // halo-safe: the overshoot stays modest on this 64-level step
    expect(peak(sharp)).toBeLessThan(peak(plain) + 40);
  });

  it('a hard cut inside one clip stays a cut at denoise 1 (no ghosting)', () => {
    // Two greys 16 luma levels apart: above the strongest threshold (0.05 of the range = 12.75 levels).
    const source = `color=c=0x303030:s=${W}x${H}:r=25:d=0.6[a];color=c=0x404040:s=${W}x${H}:r=25:d=0.6[b];[a][b]concat=n=2:v=1`;
    const fc = (grade: Record<string, unknown>): string =>
      [source, 'format=yuv420p', chain(grade), 'format=gray'].filter((part) => part !== '').join(',');
    const run = (grade: Record<string, unknown>): number[] => {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', fc(grade), '-f', 'rawvideo', '-'], {
        maxBuffer: 1 << 26,
      });

      return Array.from({ length: Math.floor(raw.length / (W * H)) }, (_, i) => raw[i * W * H + (W * H) / 2]);
    };
    const plain = run({});
    const denoised = run({ denoise: 1 });

    // every frame, before and after the cut, is exactly the untouched level: zero frames blend
    expect(denoised).toEqual(plain);
    expect(new Set(denoised).size).toBe(2);
  });

  it('sharpen leaves chroma untouched on a coloured edge', () => {
    const edge = `color=c=0xc03030:s=${W}x${H}:r=25,drawbox=x=${W / 2}:y=0:w=${W / 2}:h=${H}:c=0x30c030:t=fill`;
    const planes = (grade: Record<string, unknown>): Buffer => {
      const vf = [edge, 'format=yuv420p', chain(grade)].filter((part) => part !== '').join(',');

      return execFileSync(
        'ffmpeg',
        ['-v', 'error', '-f', 'lavfi', '-i', vf, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
        { maxBuffer: 1 << 26 }
      );
    };
    const plain = planes({});
    const sharp = planes({ sharpen: 1 });
    const chromaStart = W * H;

    expect(Buffer.compare(sharp.subarray(chromaStart), plain.subarray(chromaStart))).toBe(0);
    // while the luma did change at the edge
    expect(Buffer.compare(sharp.subarray(0, chromaStart), plain.subarray(0, chromaStart))).not.toBe(0);
  });

  it('sharpen leaves a flat card flat', () => {
    const sharp = lumaFrames(FLAT_CARD, { sharpen: 1 }, 0.2)[2];
    const plain = lumaFrames(FLAT_CARD, {}, 0.2)[2];

    expect(Buffer.compare(sharp, plain)).toBe(0);
  });
});
