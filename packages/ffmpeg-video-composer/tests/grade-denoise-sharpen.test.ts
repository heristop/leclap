import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';
import { GradeSchema } from '@/schemas/effects.schemas';
import { gradeToFilters } from '@/editor/presets/looks';
import { applyFilterCompat, engineCapabilities } from '@/editor/utils/filter-compat';
import { CAPABILITY_FEATURES, FEATURE_FILTERS } from '@/core/capabilities';
import { templateFeatureUses } from '@/services/capability-validation';
import FilterManager from '@/editor/managers/FilterManager';
import { hasFfmpeg } from './fixtures/fx-test-kit';
import type { Filter } from '@/core/types';

// grade.denoise (atadenoise, a temporal denoiser: hqdn3d is GPL-only) and grade.sharpen (unsharp, luma only).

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

  it('denoises with atadenoise, scaling the thresholds and window with the strength', () => {
    const light = String(gradeToFilters({ denoise: 0.25 } as never)[0].value);
    const strong = String(gradeToFilters({ denoise: 1 } as never)[0].value);
    const num = (text: string, key: string): number => Number(new RegExp(`(?:^|:)${key}=([\\d.]+)`).exec(text)?.[1]);

    expect(gradeToFilters({ denoise: 0.5 } as never)[0].type).toBe('atadenoise');
    expect(num(strong, '0a')).toBeGreaterThan(num(light, '0a'));
    expect(num(strong, 's')).toBeGreaterThan(num(light, 's'));
    expect(num(strong, 's') % 2).toBe(1);
    // device-safe window: the frames held in memory stay bounded
    expect(num(strong, 's')).toBeLessThanOrEqual(9);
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
  });
});

describe('probed features', () => {
  it('atadenoise and unsharp are probed features backed by their filters', () => {
    expect(CAPABILITY_FEATURES).toContain('atadenoise');
    expect(CAPABILITY_FEATURES).toContain('unsharp');
    expect(FEATURE_FILTERS.atadenoise).toEqual(['atadenoise']);
    expect(FEATURE_FILTERS.unsharp).toEqual(['unsharp']);
  });

  it('a grade using them is reported as a feature use', () => {
    const uses = templateFeatureUses({
      sections: [{ name: 'a', type: 'color_background', grade: { denoise: 0.5, sharpen: 0.5 } }],
    });

    expect(uses.map((use) => use.feature).sort()).toEqual(['atadenoise', 'unsharp']);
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

// A hard vertical step (dark left, light right) under temporally random noise.
const NOISY_STEP = `color=c=0x303030:s=${W}x${H}:r=25,drawbox=x=${W / 2}:y=0:w=${W / 2}:h=${H}:c=0xc0c0c0:t=fill,noise=alls=10:allf=t`;
const SHARP_STEP = `color=c=0x606060:s=${W}x${H}:r=25,drawbox=x=${W / 2}:y=0:w=${W / 2}:h=${H}:c=0xa0a0a0:t=fill`;
const FLAT_CARD = `color=c=0x808080:s=${W}x${H}:r=25`;

describe.runIf(ffmpeg)('real renders', () => {
  it('denoise cuts the variance of a noisy source and keeps the edge', () => {
    const before = lumaFrames(NOISY_STEP, {}, 1.2).slice(8);
    const after = lumaFrames(NOISY_STEP, { denoise: 0.75 }, 1.2).slice(8);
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

  it('sharpen leaves a flat card flat', () => {
    const sharp = lumaFrames(FLAT_CARD, { sharpen: 1 }, 0.2)[2];
    const plain = lumaFrames(FLAT_CARD, {}, 0.2)[2];

    expect(Buffer.compare(sharp, plain)).toBe(0);
  });
});
