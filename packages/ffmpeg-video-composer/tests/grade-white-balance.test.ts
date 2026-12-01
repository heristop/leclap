import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';
import { GradeSchema } from '@/schemas/effects.schemas';
import { gradeToFilters, whiteBalanceGains } from '@/editor/presets/looks';
import { templateFeatureUses } from '@/services/capability-validation';
import { hasFfmpeg } from './fixtures/fx-test-kit';

// grade.temperature (-1 cool .. +1 warm) and grade.tint (-1 green .. +1 magenta): one luma-preserving
// `colorchannelmixer` of channel gains (black stays black), with the gains that keep a neutral's luma.

// Every real-render case spawns FFmpeg several times: give them room under a loaded host.
vi.setConfig({ testTimeout: 30000 });

const W = 64;
const H = 36;

function chain(grade: Record<string, unknown>): string {
  return gradeToFilters(grade as never)
    .map((filter) => `${filter.type}=${String(filter.value ?? '')}`)
    .join(',');
}

describe('grade.temperature / grade.tint schema', () => {
  it('accepts -1..1 and refuses the rest', () => {
    expect(GradeSchema.safeParse({ temperature: 0.5, tint: -1 }).success).toBe(true);
    expect(GradeSchema.safeParse({ temperature: -1, tint: 1 }).success).toBe(true);
    expect(GradeSchema.safeParse({ temperature: 1.1 }).success).toBe(false);
    expect(GradeSchema.safeParse({ tint: -1.1 }).success).toBe(false);
  });
});

describe('grade.temperature / grade.tint lowering', () => {
  it('emits nothing at 0 or when absent', () => {
    expect(gradeToFilters({ temperature: 0, tint: 0 } as never)).toEqual([]);
    expect(gradeToFilters({ temperature: 0 } as never)).toEqual([]);
    expect(gradeToFilters({ contrast: 1.1 } as never).map((f) => f.type)).toEqual(['eq']);
  });

  const gain = (text: string, key: string): number => Number(new RegExp(`(?:^|:)${key}=(-?[\\d.]+)`).exec(text)?.[1]);
  const gainsOf = (grade: Record<string, unknown>): string => String(gradeToFilters(grade as never)[0].value);

  // The numbers docs/template-configuration.md states: a change to a strength constant must change both.
  it('pins the gains at +-1 to the documented values', () => {
    expect(whiteBalanceGains(1, 0)).toEqual([1.15, 0.9527, 0.85]);
    expect(whiteBalanceGains(-1, 0)).toEqual([0.85, 1.0473, 1.15]);
    expect(whiteBalanceGains(0, 1)).toEqual([1.1421, 0.9, 1.1421]);
    expect(whiteBalanceGains(0, -1)).toEqual([0.8579, 1.1, 0.8579]);
    expect(gainsOf({ temperature: 1 })).toBe('rr=1.15:gg=0.9527:bb=0.85');
  });

  it('treats values that round to unity gains at the emitted precision as absent', () => {
    expect(gradeToFilters({ temperature: 0.0001 } as never)).toEqual([]);
    expect(gradeToFilters({ temperature: 0.0002, tint: -0.0001 } as never)).toEqual([]);
    expect(gradeToFilters({ temperature: 0.01 } as never).map((f) => f.type)).toEqual(['colorchannelmixer']);
  });

  it('lowers to one colorchannelmixer of channel gains, never an additive offset that would lift black', () => {
    const filters = gradeToFilters({ temperature: 0.5, tint: 0.5 } as never);

    expect(filters.map((f) => f.type)).toEqual(['colorchannelmixer']);
    expect(
      String(filters[0].value)
        .split(':')
        .map((part) => part.split('=')[0])
    ).toEqual(['rr', 'gg', 'bb']);
  });

  it('warm raises the red gain and lowers the blue one, cool does the opposite', () => {
    expect(gain(gainsOf({ temperature: 1 }), 'rr')).toBeGreaterThan(1);
    expect(gain(gainsOf({ temperature: 1 }), 'bb')).toBeLessThan(1);
    expect(gain(gainsOf({ temperature: -1 }), 'rr')).toBeLessThan(1);
    expect(gain(gainsOf({ temperature: -1 }), 'bb')).toBeGreaterThan(1);
  });

  it('magenta lowers the green gain and raises red and blue, green does the opposite', () => {
    const magenta = gainsOf({ tint: 1 });
    const green = gainsOf({ tint: -1 });

    expect(gain(magenta, 'gg')).toBeLessThan(1);
    expect(gain(magenta, 'rr')).toBeGreaterThan(1);
    expect(gain(magenta, 'bb')).toBeGreaterThan(1);
    expect(gain(green, 'gg')).toBeGreaterThan(1);
    expect(gain(green, 'rr')).toBeLessThan(1);
  });

  it('scales with the amount', () => {
    expect(gain(gainsOf({ temperature: 0.5 }), 'rr') - 1).toBeCloseTo(
      (gain(gainsOf({ temperature: 1 }), 'rr') - 1) / 2,
      3
    );
  });

  it('runs after the user colorBalance and before sharpen', () => {
    const types = gradeToFilters({
      sharpen: 0.5,
      temperature: 0.4,
      colorBalance: { shadows: { r: 0.1 } },
    } as never).map((f) => f.type);

    expect(types).toEqual(['colorbalance', 'colorchannelmixer', 'unsharp']);
  });

  it('is a feature use of nothing new: colorchannelmixer is on every engine build', () => {
    const uses = templateFeatureUses({
      sections: [{ name: 'a', type: 'color_background', grade: { temperature: 0.5, tint: 0.2 } }],
    });

    expect(uses).toEqual([]);
  });
});

describe.runIf(hasFfmpeg())('real renders on a grey card', () => {
  /** Mean R, G, B of the card after the grade, and the luma plane of the yuv420p output the engine renders. */
  function card(grade: Record<string, unknown>, level = '808080'): { r: number; g: number; b: number; y: number } {
    const run = (format: string): Buffer => {
      const vf = [`color=c=0x${level}:s=${W}x${H}:r=25`, 'format=yuv420p', chain(grade), `format=${format}`]
        .filter((part) => part !== '')
        .join(',');

      return execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', vf, '-frames:v', '1', '-f', 'rawvideo', '-'], {
        maxBuffer: 1 << 24,
      });
    };
    const rgb = run('rgb24');
    const yuv = run('yuv420p');
    const mean = (buf: Buffer, offset: number, step: number, count: number): number => {
      let sum = 0;

      for (let i = 0; i < count; i++) sum += buf[offset + i * step];

      return sum / count;
    };

    return {
      r: mean(rgb, 0, 3, W * H),
      g: mean(rgb, 1, 3, W * H),
      b: mean(rgb, 2, 3, W * H),
      y: mean(yuv, 0, 1, W * H),
    };
  }

  it.each(['303030', '808080', 'd0d0d0'])('warm pushes red up and blue down on grey 0x%s', (level) => {
    const base = card({}, level);
    const warm = card({ temperature: 1 }, level);

    expect(warm.r).toBeGreaterThan(base.r + 6);
    expect(warm.b).toBeLessThan(base.b - 6);
  });

  it.each(['303030', '808080', 'd0d0d0'])('cool pushes blue up and red down on grey 0x%s', (level) => {
    const base = card({}, level);
    const cool = card({ temperature: -1 }, level);

    expect(cool.b).toBeGreaterThan(base.b + 6);
    expect(cool.r).toBeLessThan(base.r - 6);
  });

  it('tint moves green against magenta (red and blue together)', () => {
    const base = card({});
    const magenta = card({ tint: 1 });
    const green = card({ tint: -1 });

    expect(magenta.g).toBeLessThan(base.g - 6);
    expect(green.g).toBeGreaterThan(base.g + 6);
    expect(magenta.r + magenta.b).toBeGreaterThan(base.r + base.b);
  });

  it.each([
    ['warm', { temperature: 1 }],
    ['cool', { temperature: -1 }],
    ['magenta', { tint: 1 }],
    ['green', { tint: -1 }],
    ['both', { temperature: 0.6, tint: -0.4 }],
  ])('keeps the luma of a grey card within 2 levels (%s)', (_name, grade) => {
    for (const level of ['303030', '808080', 'd0d0d0']) {
      const base = card({}, level);
      const graded = card(grade, level);

      expect(Math.abs(graded.y - base.y), level).toBeLessThanOrEqual(2);
    }
  });

  // A white balance scales the channels, so black stays black (a lifted black reads as a navy or maroon cast).
  it.each(['000000', '101010'])('keeps black 0x%s black under every temperature and tint', (level) => {
    const base = card({}, level);

    for (const grade of [{ temperature: 1 }, { temperature: -1 }, { tint: 1 }, { tint: -1 }, { temperature: -0.8 }]) {
      const graded = card(grade, level);

      for (const channel of ['r', 'g', 'b'] as const) {
        expect(Math.abs(graded[channel] - base[channel]), `${JSON.stringify(grade)} ${channel}`).toBeLessThanOrEqual(2);
      }
    }
  });

  // Near white the boosted channel clips, so the luma guarantee is for the mid-tones and the darks only.
  it.each([
    ['101010', 1],
    ['f0f0f0', 7],
  ])('stays within the measured luma bound at the clipped end 0x%s (%i levels)', (level, bound) => {
    const base = card({}, level);

    for (const grade of [{ temperature: 1 }, { temperature: -1 }, { tint: 1 }, { tint: -1 }]) {
      expect(Math.abs(card(grade, level).y - base.y), JSON.stringify(grade)).toBeLessThanOrEqual(bound);
    }
  });

  it('zero values leave the card byte-identical', () => {
    expect(card({ temperature: 0, tint: 0 })).toEqual(card({}));
  });
});

describe.runIf(hasFfmpeg())('real compile of a graded template', () => {
  const buildDir = testBuildDir('grade-white-balance');
  const clipsDir = path.join(buildDir, 'clips');

  // A grey card encoded the way phone footage arrives: the matrix tagged BT.709 (or BT.601 for the control).
  function taggedClip(level: string, matrix: 'bt709' | 'smpte170m'): string {
    const name = `card-${level}-${matrix}.mp4`;

    fs.mkdirSync(clipsDir, { recursive: true });
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=c=0x${level}:s=320x180:r=25:d=1`,
      '-vf',
      `scale=out_color_matrix=${matrix === 'bt709' ? 'bt709' : 'bt601'}:out_range=tv,format=yuv420p`,
      '-c:v',
      'libx264',
      '-colorspace',
      matrix,
      '-color_primaries',
      matrix === 'bt709' ? 'bt709' : 'smpte170m',
      '-color_trc',
      matrix === 'bt709' ? 'bt709' : 'smpte170m',
      '-color_range',
      'tv',
      path.join(clipsDir, name),
    ]);

    return name;
  }

  async function renderedMean(
    grade: Record<string, unknown>,
    clip?: string
  ): Promise<{ r: number; b: number; y: number }> {
    const descriptor = {
      global: { orientation: 'landscape', musicEnabled: false },
      sections: [
        clip
          ? { name: 'card', type: 'video', options: { videoUrl: clip, duration: 1 }, grade }
          : { name: 'card', type: 'color_background', options: { backgroundColor: '#808080', duration: 1 }, grade },
      ],
    } as unknown as TemplateDescriptor;
    const projectConfig = {
      buildDir,
      assetsDir: clipsDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '320:180' },
      fields: {},
      userVideoPaths: {},
    } as unknown as ProjectConfig;
    const out = await compile(projectConfig, descriptor);

    expect(out).not.toBeNull();

    const frame = (format: string): Buffer =>
      execFileSync(
        'ffmpeg',
        [
          '-v',
          'error',
          '-i',
          String(out),
          '-vf',
          String.raw`select=eq(n\,5)`,
          '-frames:v',
          '1',
          '-pix_fmt',
          format,
          '-f',
          'rawvideo',
          '-',
        ],
        { maxBuffer: 1 << 26 }
      );
    const rgb = frame('rgb24');
    const gray = frame('gray');
    const mean = (buf: Buffer, offset: number, step: number): number => {
      let sum = 0;

      for (let i = offset; i < buf.length; i += step) sum += buf[i];

      return sum / Math.ceil((buf.length - offset) / step);
    };

    return { r: mean(rgb, 0, 3), b: mean(rgb, 2, 3), y: mean(gray, 0, 1) };
  }

  it('a warm grade renders a grey card redder than blue, a cool one the reverse, without moving its luma', async () => {
    const plain = await renderedMean({});
    const warm = await renderedMean({ temperature: 1 });
    const cool = await renderedMean({ temperature: -1 });

    expect(warm.r - warm.b).toBeGreaterThan(plain.r - plain.b + 20);
    expect(cool.b - cool.r).toBeGreaterThan(plain.b - plain.r + 20);
    expect(Math.abs(warm.y - plain.y)).toBeLessThanOrEqual(3);
    expect(Math.abs(cool.y - plain.y)).toBeLessThanOrEqual(3);
  }, 120000);

  // Luma is what a viewer reads as brightness: the offsets must not move it whichever matrix the clip is tagged with.
  it.each([['bt709' as const], ['smpte170m' as const]])(
    'keeps the luma of a grey card tagged %s within 2 levels, every grade, dark to light',
    async (matrix) => {
      const grades: [string, Record<string, unknown>][] = [
        ['warm', { temperature: 1 }],
        ['cool', { temperature: -1 }],
        ['magenta', { tint: 1 }],
        ['green', { tint: -1 }],
        ['both', { temperature: 0.6, tint: -0.4 }],
      ];

      for (const level of ['303030', '808080', 'd0d0d0']) {
        const clip = taggedClip(level, matrix);
        const plain = await renderedMean({}, clip);

        for (const [name, grade] of grades) {
          const graded = await renderedMean(grade, clip);

          expect(Math.abs(graded.y - plain.y), `${matrix} 0x${level} ${name}`).toBeLessThanOrEqual(2);
        }
      }
    },
    240000
  );
});
