import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { compile, container } from '@/index';
import type AbstractLogger from '@/platform/logging/AbstractLogger';
import type { MapAnimationInput, ProjectConfig, TemplateDescriptor } from '@/core/types';
import { InputSchema } from '@/schemas/template.schemas';
import { GlobalAnimationSchema } from '@/schemas/global.schemas';
import { effectiveBlend } from '@/schemas/layer-composite.schemas';
import { TemplateValidator } from '@/services/TemplateValidator';
import { blendOver } from '@/editor/presets/layer-blend';
import { compositeLayer } from '@/editor/presets/layer-composite';
import { keyBlackLeg } from '@/editor/presets/remove-black';
import { DEVICE_FILTERS } from '@/editor/utils/device-filters.generated';
import { ENGINE_EMITTED_FILTERS } from '@/editor/utils/filter-compat';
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

  it('allows screen and add beside it, refuses every other blend mode (normal included)', () => {
    for (const blend of ['screen', 'add']) {
      expect(InputSchema.safeParse(card({ removeBlack: true, blend })).success, blend).toBe(true);
    }

    for (const blend of ['normal', 'multiply', 'overlay', 'darken', 'lighten', 'difference']) {
      const result = InputSchema.safeParse(card({ removeBlack: true, blend }));

      expect(result.success, blend).toBe(false);
      expect(result.error?.issues[0]?.path, blend).toEqual(['options', 'removeBlack']);
    }

    expect(InputSchema.safeParse(card({ removeBlack: false, blend: 'multiply' })).success).toBe(true);
  });

  it('is accepted on a whole-video animation', () => {
    expect(GlobalAnimationSchema.safeParse({ url: 'sparks.webm', removeBlack: true }).success).toBe(true);
    expect(GlobalAnimationSchema.safeParse({ url: 'sparks.webm', removeBlack: 'yes' }).success).toBe(false);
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
  const lower = (options: Record<string, unknown>, have: (filter: string) => boolean = () => true) => {
    const segment = { filtersMapList: [] as string[], mapsList: [] as string[] };
    const legFilters = ['scale=160:120', 'setsar=1'];
    const advice: string[] = [];
    const done = compositeLayer({
      input: {
        name: 'sparks',
        type: 'animation',
        url: 'sparks.apng',
        extension: 'apng',
        options: options as MapAnimationInput['options'],
      },
      inputIndex: 2,
      base: 'bg',
      legFilters,
      overlay: '0:0:eof_action=pass',
      segment,
      filters: { frameRate: () => 30, supports: have, advise: (m) => advice.push(m), addFilter: () => '' },
    });

    return { done, graph: segment.filtersMapList.join(';'), legFilters, advice };
  };
  const noBlend = (filter: string) => filter !== 'blend';

  it('leaves a layer without the option on the plain overlay path', () => {
    expect(lower({})).toMatchObject({ done: false, graph: '', legFilters: ['scale=160:120', 'setsar=1'] });
    expect(lower({ removeBlack: false }).done).toBe(false);
  });

  it('screens the layer over the picture', () => {
    const { done, graph } = lower({ removeBlack: true });

    expect(done).toBe(true);
    expect(graph).toContain('blend=c0_mode=screen:c1_mode=screen:c2_mode=screen');
  });

  it('degrades to a colorkey of black, not an opaque box, on a build without blend', () => {
    const { done, legFilters, advice } = lower({ removeBlack: true }, noBlend);

    expect(done).toBe(false);
    expect(legFilters).toEqual(['format=rgba', 'colorkey=black:0.2:0.3', 'scale=160:120', 'setsar=1']);
    expect(advice).toHaveLength(1);
    expect(advice[0]).toContain('[blend_unavailable]');
    expect(advice[0]).toContain('colorkey');
  });

  it('keys after a leading frame-rate conform', () => {
    const segment = { filtersMapList: [] as string[], mapsList: [] as string[] };
    const legFilters = ['fps=30', 'scale=160:120'];

    compositeLayer({
      input: {
        name: 's',
        type: 'animation',
        url: 's.apng',
        extension: 'apng',
        options: { removeBlack: true } as MapAnimationInput['options'],
      },
      inputIndex: 2,
      base: 'bg',
      legFilters,
      overlay: '0:0:eof_action=pass',
      segment,
      filters: { frameRate: () => 30, supports: noBlend, advise: () => undefined, addFilter: () => '' },
    });

    expect(legFilters.slice(0, 3)).toEqual(['fps=30', 'format=rgba', 'colorkey=black:0.2:0.3']);
  });

  it('the keyed leg makes black transparent and keeps the lit pixels (real FFmpeg)', () => {
    const { legFilters } = lower({ removeBlack: true }, noBlend);
    const chain = legFilters.filter((f) => !f.startsWith('scale') && f !== 'setsar=1').join(',');
    const graph =
      'color=c=0x404040:s=64x32:r=10:d=0.2,format=yuv420p[base];' +
      `color=c=black:s=16x16:r=10:d=0.2,drawbox=x=8:y=0:w=8:h=16:color=white:t=fill,${chain}[leg];` +
      '[base][leg]overlay=8:8:format=auto[out]';
    const raw = execFileSync('ffmpeg', [
      '-v',
      'error',
      '-filter_complex',
      graph,
      '-map',
      '[out]',
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ]);
    const px = (x: number, y: number) => raw[(y * 64 + x) * 3];

    expect(Math.abs(px(10, 16) - 64)).toBeLessThanOrEqual(3);
    expect(px(20, 16)).toBeGreaterThan(240);
  });
});

describe('removeBlack device filters', () => {
  it('screened or keyed, it lowers to device filters only', () => {
    const screened = blendOver({
      base: 'bg',
      leg: 'sparks',
      overlay: '0:0:eof_action=pass:shortest=1',
      mode: 'screen',
      prefix: 'rb',
      out: 'out',
    }).join(';');
    const keyed = ['scale=160:120'];

    keyBlackLeg(keyed);

    const names = new Set([
      ...screened
        .replaceAll(/\[[^\]]*\]/g, ' ')
        .split(/[;,\s]+/)
        .filter(Boolean)
        .map((filter) => filter.split('=')[0]),
      ...keyed.map((filter) => filter.split('=')[0]),
    ]);

    expect(names).toEqual(new Set(['split', 'format', 'colorchannelmixer', 'overlay', 'blend', 'scale', 'colorkey']));

    for (const name of names) {
      expect(DEVICE_FILTERS.has(name), `removeBlack emits "${name}"`).toBe(true);
      expect(ENGINE_EMITTED_FILTERS as readonly string[], name).toContain(name);
    }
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

  it('says what the layer degrades to: a black colorkey, not a plain composite', () => {
    const [advisory] = collectCompositeWarnings(template({ removeBlack: true }), { blend: false });

    expect(advisory.message).toContain('colorkey');
    expect(advisory.message).not.toContain('composited normally');
  });

  it('advises an animation input whose format is skipped, naming the accepted ones', () => {
    const animation = (url: string) => ({
      global: { orientation: 'landscape', musicEnabled: false },
      sections: [
        {
          name: 's',
          type: 'color_background',
          options: { duration: 2 },
          inputs: [{ name: 'fire', type: 'animation', url, options: { removeBlack: true } }],
        },
      ],
    });
    const codes = (url: string) => collectCompositeWarnings(animation(url)).map((w) => `${w.code} ${w.path}`);

    for (const url of ['fire.mp4', 'videos/fire.MOV', 'https://cdn.example/fire.mp4?x=1']) {
      expect(codes(url), url).toEqual(['animation_format_unsupported sections[0].inputs[0].url']);
    }

    const [advisory] = collectCompositeWarnings(animation('fire.mp4'));

    expect(advisory.severity).toBe('warn');
    expect(advisory.message).toContain('.apng');
    expect(advisory.message).toContain('.webm');
    expect(advisory.hint).toContain('webm');

    for (const url of ['fire.webm', 'fire.APNG', 'fire.gif', 'fire.webp', '{{ clip }}', '']) {
      expect(codes(url), url).toEqual([]);
    }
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
    // Dim square only lifts the ground: screen of #202020 over #404040 = 255 - 191 * 223 / 255 = 88.
    near(px(80 + 120, 30 + 60), [88, 88, 88], 6);
  }, 180000);

  it('shows the plain black card without the option', async () => {
    const output = (await compile(configFor(path.join(buildDir, 'off')), html(false))) as string;
    const px = firstFrame(output);

    near(px(85, 35), [0, 0, 0], 6);
  }, 180000);
});

// ── real layer types: an animation clip generated at test time, a whole-video overlay ────────────────

const media = path.join(buildDir, 'media');
const lit = (hex: string) =>
  `drawbox=x=20:y=40:w=40:h=40:color=white:t=fill,drawbox=x=100:y=40:w=40:h=40:color=${hex}:t=fill`;

// A black 160x120 clip: a white 40 px square at (20,40) and a dim one at (100,40), 10 frames.
function makeClip(file: string, codecArgs: string[], dim = '0x202020'): string {
  fs.mkdirSync(media, { recursive: true });
  const out = path.join(media, file);

  execFileSync('ffmpeg', [
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'color=c=black:s=160x120:r=10:d=1',
    '-vf',
    `${lit(dim)},format=rgba`,
    ...codecArgs,
    out,
  ]);

  return out;
}

const animationTemplate = (url: string, options: Record<string, unknown>) =>
  ({
    global: { orientation: 'landscape', fps: 10, musicEnabled: false },
    sections: [
      {
        name: 'stage',
        type: 'color_background',
        options: { backgroundColor: '#404040', duration: 1 },
        inputs: [{ name: 'sparks', type: 'animation', url, options: { position: '80:30', loop: true, ...options } }],
      },
    ],
  }) as unknown as TemplateDescriptor;

function mediaConfig(dir: string): ProjectConfig {
  return { ...configFor(dir), assetsDir: media } as ProjectConfig;
}

function frameAt(file: string, n: number): (x: number, y: number) => number[] {
  const raw = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-vf',
      `select=eq(n\\,${n})`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      'pipe:1',
    ],
    { maxBuffer: W * H * 4 }
  );

  return (x, y) => [...raw.subarray((y * W + x) * 3, (y * W + x) * 3 + 3)];
}

const BLACK_AT = [85, 35] as const;
const BRIGHT_AT = [120, 90] as const;
const DIM_AT = [200, 90] as const;

describe('removeBlack on an animation layer (real clip, real render)', () => {
  const apng = () => makeClip('sparks.apng', ['-plays', '0', '-f', 'apng']);

  it('lets the ground through the black and keeps the light', async () => {
    apng();

    const output = (await compile(
      mediaConfig(path.join(buildDir, 'anim')),
      animationTemplate('sparks.apng', { removeBlack: true })
    )) as string;
    const px = frameAt(output, 3);

    near(px(...BLACK_AT), [64, 64, 64]);
    near(px(...BRIGHT_AT), [255, 255, 255], 6);
    near(px(...DIM_AT), [88, 88, 88], 6);
  }, 180000);

  it('opacity scales the light that is added, and the black stays the ground', async () => {
    apng();

    const output = (await compile(
      mediaConfig(path.join(buildDir, 'opacity')),
      animationTemplate('sparks.apng', { removeBlack: true, opacity: 0.5 })
    )) as string;
    const px = frameAt(output, 3);

    near(px(...BLACK_AT), [64, 64, 64]);
    // 64 * 0.5 + 255 * 0.5 = 160; the dim square: 64 * 0.5 + 88 * 0.5 = 76.
    near(px(...BRIGHT_AT), [160, 160, 160], 8);
    near(px(...DIM_AT), [76, 76, 76], 6);
  }, 180000);

  it('follows an opacity track: invisible at the start, full light after the fade', async () => {
    apng();

    const template = animationTemplate('sparks.apng', {
      removeBlack: true,
      animate: {
        opacity: [
          { t: 0, v: 0 },
          { t: 0.5, v: 1 },
        ],
      },
    });
    const output = (await compile(mediaConfig(path.join(buildDir, 'fade')), template)) as string;

    near(frameAt(output, 0)(...BRIGHT_AT), [64, 64, 64], 8);
    near(frameAt(output, 8)(...BRIGHT_AT), [255, 255, 255], 8);
    near(frameAt(output, 8)(...BLACK_AT), [64, 64, 64]);
  }, 180000);

  it('add beside it sums the light instead of screening it', async () => {
    apng();

    const output = (await compile(
      mediaConfig(path.join(buildDir, 'add')),
      animationTemplate('sparks.apng', { removeBlack: true, blend: 'add' })
    )) as string;
    const px = frameAt(output, 3);

    near(px(...BLACK_AT), [64, 64, 64]);
    // 64 + 32 = 96 (screen gives 88).
    near(px(...DIM_AT), [96, 96, 96], 5);
  }, 180000);

  it('removeBlack: false compiles to the same graph as no option', async () => {
    apng();

    const graphs: string[] = [];

    for (const [dir, options] of [
      ['absent', {}],
      ['false', { removeBlack: false }],
    ] as const) {
      await compile(mediaConfig(path.join(buildDir, `same-${dir}`)), animationTemplate('sparks.apng', options), {
        onManifest: (manifest) => graphs.push(manifest.graph.commands.join('\n')),
      });
    }

    expect(graphs).toHaveLength(2);
    expect(graphs[0]).not.toContain('blend=');
    expect(graphs[1].replaceAll('same-false', 'same-absent')).toBe(graphs[0]);
  }, 180000);

  it('works on a black-background .webm, the video format an animation input takes', async () => {
    makeClip('sparks.webm', ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuv420p', '-b:v', '2M']);

    const output = (await compile(
      mediaConfig(path.join(buildDir, 'webm')),
      animationTemplate('sparks.webm', { removeBlack: true })
    )) as string;
    const px = frameAt(output, 3);

    near(px(...BLACK_AT), [64, 64, 64], 6);
    near(px(...BRIGHT_AT), [255, 255, 255], 12);
  }, 180000);

  it('does not take an .mp4: the input is skipped, so the layer is never drawn (convert it to .webm)', async () => {
    makeClip('sparks.mp4', ['-c:v', 'libx264', '-pix_fmt', 'yuv420p']);

    const warn = vi.spyOn(container.resolve<AbstractLogger>('logger'), 'warn');

    const output = (await compile(
      mediaConfig(path.join(buildDir, 'mp4')),
      animationTemplate('sparks.mp4', { removeBlack: true })
    )) as string;

    near(frameAt(output, 3)(...BRIGHT_AT), [64, 64, 64]);
    expect(warn.mock.calls.map(([message]) => message).join('\n')).toMatch(
      /\[animation_format_unsupported\].*sparks.*\.mp4.*\.webm/
    );
    warn.mockRestore();
  }, 180000);
});

describe('removeBlack on a whole-video animation (global.animations)', () => {
  it('lets the section show through the black and keeps the light', async () => {
    makeClip('global-sparks.apng', ['-plays', '0', '-f', 'apng']);

    const template = {
      global: {
        orientation: 'landscape',
        fps: 10,
        musicEnabled: false,
        animations: [{ url: 'global-sparks.apng', position: '80:30', removeBlack: true, loop: true }],
      },
      sections: [{ name: 'stage', type: 'color_background', options: { backgroundColor: '#404040', duration: 1 } }],
    } as unknown as TemplateDescriptor;

    expect(new TemplateValidator().validateTemplate(template).errors ?? []).toEqual([]);

    const output = (await compile(mediaConfig(path.join(buildDir, 'global')), template)) as string;
    const px = frameAt(output, 3);

    near(px(...BLACK_AT), [64, 64, 64]);
    near(px(...BRIGHT_AT), [255, 255, 255], 8);
    near(px(...DIM_AT), [88, 88, 88], 6);
  }, 180000);
});
