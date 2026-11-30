import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { MapAnimationInput, ProjectConfig, TemplateDescriptor } from '@/core/types';
import { InputSchema } from '@/schemas/template.schemas';
import { effectiveBlend } from '@/schemas/layer-composite.schemas';
import { TemplateValidator } from '@/services/TemplateValidator';
import { compositeLayer } from '@/editor/presets/layer-composite';
import { collectCompositeWarnings } from '@/services/composite-lint';
import { testBuildDir } from './fixtures/build-dir';

const card = (options: Record<string, unknown>) => ({
  name: 'sparks',
  type: 'html',
  html: '<div></div>',
  width: 100,
  height: 100,
  options,
});

describe('removeBlack schema', () => {
  it('accepts true and false', () => {
    expect(InputSchema.safeParse(card({ removeBlack: true })).success).toBe(true);
    expect(InputSchema.safeParse(card({ removeBlack: false })).success).toBe(true);
  });

  it('rejects anything but a boolean', () => {
    for (const removeBlack of [{ similarity: 0.2 }, 1, 'yes', null]) {
      expect(InputSchema.safeParse(card({ removeBlack })).success, JSON.stringify(removeBlack)).toBe(false);
    }
  });

  it('allows normal, screen and add beside it, refuses the other blend modes', () => {
    for (const blend of ['normal', 'screen', 'add']) {
      expect(InputSchema.safeParse(card({ removeBlack: true, blend })).success, blend).toBe(true);
    }

    const result = InputSchema.safeParse(card({ removeBlack: true, blend: 'multiply' }));

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['options', 'removeBlack']);
  });

  it('refuses a clip beside it, like any blend', () => {
    const result = InputSchema.safeParse(card({ removeBlack: true, clip: { x: 0, y: 0, w: 10, h: 10 } }));

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['options', 'removeBlack']);
  });
});

describe('effectiveBlend', () => {
  it('is screen for removeBlack, the authored mode otherwise, and normal when absent', () => {
    expect(effectiveBlend({})).toBe('normal');
    expect(effectiveBlend({ removeBlack: false })).toBe('normal');
    expect(effectiveBlend({ removeBlack: true })).toBe('screen');
    expect(effectiveBlend({ removeBlack: true, blend: 'normal' })).toBe('screen');
    expect(effectiveBlend({ removeBlack: true, blend: 'add' })).toBe('add');
    expect(effectiveBlend({ blend: 'multiply' })).toBe('multiply');
  });
});

describe('removeBlack lowering', () => {
  const lower = (options: Record<string, unknown>) => {
    const segment = { filtersMapList: [] as string[], mapsList: [] as string[] };
    const done = compositeLayer({
      input: { name: 'sparks', type: 'video', url: 'x.mp4', options } as unknown as MapAnimationInput,
      inputIndex: 2,
      base: 'bg',
      legFilters: [],
      overlay: '0:0:eof_action=pass',
      segment,
      filters: { frameRate: () => 30, supports: () => true, advise: () => undefined, addFilter: () => '' },
    });

    return { done, graph: segment.filtersMapList.join(';') };
  };

  it('leaves a layer without the option on the plain overlay path', () => {
    expect(lower({})).toEqual({ done: false, graph: '' });
    expect(lower({ removeBlack: false }).done).toBe(false);
  });

  it('screens the layer over the picture', () => {
    const { done, graph } = lower({ removeBlack: true });

    expect(done).toBe(true);
    expect(graph).toContain('blend=c0_mode=screen:c1_mode=screen:c2_mode=screen');
  });
});

describe('removeBlack advisories and validation', () => {
  const template = (options: Record<string, unknown>) => ({
    global: { orientation: 'landscape', musicEnabled: false },
    sections: [
      {
        name: 's',
        type: 'color_background',
        options: { duration: 2 },
        inputs: [{ name: 'c', type: 'html', html: '<div></div>', width: 100, height: 100, options }],
      },
    ],
  });

  it('warns on a build without the blend filter, and only then', () => {
    const on = template({ removeBlack: true });

    expect(collectCompositeWarnings(on, { blend: false }).map((w) => `${w.code} ${w.path}`)).toEqual([
      'blend_unavailable sections[0].inputs[0].options.removeBlack',
    ]);
    expect(collectCompositeWarnings(on, { blend: true })).toEqual([]);
    expect(collectCompositeWarnings(template({}), { blend: false })).toEqual([]);
  });

  it('refuses a mask beside removeBlack', () => {
    const t = template({ removeBlack: true, mask: { shape: { type: 'rect', x: 0, y: 0, w: 10, h: 10 } } });
    const codes = (new TemplateValidator().validateTemplate(t).errors ?? []).map((e) => e.code);

    expect(codes).toContain('mask_with_composite');
  });
});

const W = 320;
const H = 180;
const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('remove-black');

// A #404040 ground, and over it a black 160x120 sprite holding a bright (#FFC040) 40 px square and a dim
// (#202020) one. removeBlack keeps the lit squares and lets the ground show through the black.
const html = (removeBlack: boolean) =>
  ({
    global: { orientation: 'landscape', fps: 10, musicEnabled: false },
    sections: [
      {
        name: 'stage',
        type: 'color_background',
        options: { backgroundColor: '#404040', duration: 1 },
        inputs: [
          {
            name: 'sparks',
            type: 'html',
            html: '<div class="s"><i class="a"></i><i class="b"></i></div>',
            css:
              '.s { position: relative; width: 160px; height: 120px; background: #000000; }' +
              '.a { position: absolute; left: 20px; top: 40px; width: 40px; height: 40px; background: #FFC040; }' +
              '.b { position: absolute; left: 100px; top: 40px; width: 40px; height: 40px; background: #202020; }',
            width: 160,
            height: 120,
            options: { position: '80:30', ...(removeBlack ? { removeBlack: true } : {}) },
          },
        ],
      },
    ],
  }) as unknown as TemplateDescriptor;

function configFor(dir: string): ProjectConfig {
  return {
    buildDir: dir,
    assetsDir: libDir,
    currentLocale: 'en',
    fields: {},
    userVideoPaths: {},
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: `${W}:${H}` },
  } as unknown as ProjectConfig;
}

function firstFrame(file: string): (x: number, y: number) => number[] {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { maxBuffer: W * H * 4 }
  );

  return (x, y) => [...raw.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
}

function near(actual: number[], expected: number[], tolerance = 8): void {
  for (const [i, value] of actual.entries()) {
    expect(Math.abs(value - expected[i]), `${actual.join(',')} vs ${expected.join(',')}`).toBeLessThanOrEqual(
      tolerance
    );
  }
}

describe('removeBlack real render', () => {
  it('lets the ground through the black and keeps the lit pixels', async () => {
    const template = html(true);

    expect(new TemplateValidator().validateTemplate(template).errors ?? []).toEqual([]);

    const output = (await compile(configFor(path.join(buildDir, 'on')), template)) as string;
    const px = firstFrame(output);

    // Black sprite area (80 + 5, 30 + 5): the #404040 ground, untouched.
    near(px(85, 35), [64, 64, 64]);
    // Outside the sprite: the ground.
    near(px(10, 10), [64, 64, 64]);
    // Bright square at sprite (20..60, 40..80): screen of #FFC040 over #404040.
    near(px(80 + 40, 30 + 60), [255, 208, 112], 12);
    // Dim square only brightens the ground: screen of #202020 over #404040 = #504F50-ish.
    near(px(80 + 120, 30 + 60), [80, 80, 80], 8);
  }, 180000);

  it('shows the plain black card without the option', async () => {
    const output = (await compile(configFor(path.join(buildDir, 'off')), html(false))) as string;
    const px = firstFrame(output);

    near(px(85, 35), [0, 0, 0], 6);
  }, 180000);
});
