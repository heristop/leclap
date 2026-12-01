import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { aspectPatch, buildDescriptor, toEditorState } from '../../leclap-creative-kit/src/editor/templateEditorModel';
import { testBuildDir } from './fixtures/build-dir';

// What the builders export for a custom aspect is what they drew: the engine authors the template in the
// aspect's own frame, so a box the builder placed at x=2000 on a 3:1 frame lands at x=2000 in the render.

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('custom-aspect-builder-render');

const config = {
  buildDir,
  assetsDir: libDir,
  currentLocale: 'en',
  audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
  videoConfig: {},
} as unknown as ProjectConfig;

// A section with a 100 px red box at (x, y) over black, in the authored frame the builder drew it in.
const boxed = (global: Record<string, unknown>, x: number | string, y: number) =>
  ({
    global: { musicEnabled: false, transition: { type: 'cut' }, ...global },
    sections: [
      {
        name: 'a',
        type: 'color_background',
        options: { backgroundColor: '#000000', duration: 1 },
        filters: [{ type: 'drawbox', values: { x, y, w: 100, h: 100, color: '#FF0000', t: 'fill' } }],
      },
    ],
  }) as unknown as TemplateDescriptor;

async function render(descriptor: TemplateDescriptor): Promise<string> {
  const captured: { error?: Error } = {};
  const output = await compile(config, descriptor, { onError: (error) => (captured.error = error) });

  expect(captured.error?.message).toBeUndefined();

  return output as string;
}

function dims(file: string): string {
  return execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  }).trim();
}

const isRed = ([r, g, b]: [number, number, number]) => r > 200 && g + b < 60;
function pixel(file: string, x: number, y: number): [number, number, number] {
  const out = execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `crop=2:2:${x}:${y}`,
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { encoding: 'buffer' }
  );

  return [out[0], out[1], out[2]];
}

describe('a custom aspect exported by the builder renders where the builder drew', () => {
  it.each([
    { ratio: ['3', '1'], size: '2160,720', box: [2050, 150], empty: [1000, 150] },
    { ratio: ['2', '5'], size: '720,1800', box: [650, 1650], empty: [100, 200] },
  ])(
    '$ratio: a box at the far corner is where the builder drew it',
    async ({ ratio, size, box, empty }) => {
      const [bx, by] = box;
      const [ox, oy] = empty;
      const state = { ...toEditorState(null), ...aspectPatch(ratio[0], ratio[1]) };
      const output = await render(boxed(buildDescriptor(state).global as Record<string, unknown>, bx - 50, by - 50));

      expect(dims(output)).toBe(size);
      expect(isRed(pixel(output, bx, by))).toBe(true);
      expect(pixel(output, ox, oy)[0]).toBeLessThan(30);
    },
    300000
  );

  it('an aspect with a portrait platform still authors in the aspect frame', async () => {
    const output = await render(boxed({ aspect: '3:1', platform: 'tiktok' }, 2000, 100));

    expect(dims(output)).toBe('2160,720');
    expect(isRed(pixel(output, 2050, 150))).toBe(true);
  }, 300000);

  it('an explicit orientation beside an aspect authors in that frame, letterboxed into the aspect frame', async () => {
    const output = await render(boxed({ orientation: 'landscape', aspect: '3:1' }, 1000, 100));

    // 1280x720 centred in 2160x720: a box at x=1000 sits at x=1440.
    expect(dims(output)).toBe('2160,720');
    expect(isRed(pixel(output, 1490, 150))).toBe(true);
    expect(pixel(output, 1050, 150)[0]).toBeLessThan(30);
  }, 300000);

  it('a colour layer given as a fraction of the frame resolves against the full output canvas, not the authored box', async () => {
    const descriptor = {
      global: { musicEnabled: false, transition: { type: 'cut' }, orientation: 'landscape', aspect: '3:1' },
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: {
            backgroundColor: '#000000',
            duration: 1,
            layers: [{ color: '#FF0000', opacity: 1, x: 'iw*0.5', y: '0', w: 'iw*0.25', h: 'ih*0.5' }],
          },
        },
      ],
    } as unknown as TemplateDescriptor;
    const output = await render(descriptor);

    expect(dims(output)).toBe('2160,720');
    // iw*0.5 of the 2160 canvas is x=1080 (a box 540 wide), not 640 of the 1280 authored frame.
    expect(isRed(pixel(output, 1300, 100))).toBe(true);
    expect(isRed(pixel(output, 1700, 100))).toBe(false);
    expect(isRed(pixel(output, 900, 100))).toBe(false);
    expect(isRed(pixel(output, 1300, 500))).toBe(false);
  }, 300000);

  it("a frame-relative expression (the layers' iw*fraction) resolves against the full output canvas too", async () => {
    const output = await render(boxed({ orientation: 'landscape', aspect: '3:1' }, 'iw*0.9', 100));

    expect(dims(output)).toBe('2160,720');
    // iw*0.9 of the 2160 canvas is x=1944: the box covers 1944..2044, not the letterboxed frame's 1152.
    expect(isRed(pixel(output, 1990, 150))).toBe(true);
    expect(isRed(pixel(output, 1640, 150))).toBe(false);
  }, 300000);

  it('drawtext (w-text_w)*fraction, how a text overlay is placed, is laid across the full output canvas', async () => {
    const descriptor = {
      global: { musicEnabled: false, transition: { type: 'cut' }, orientation: 'landscape', aspect: '3:1' },
      sections: [
        {
          name: 'a',
          type: 'color_background',
          options: { backgroundColor: '#000000', duration: 1 },
          filters: [
            {
              type: 'drawtext',
              values: { text: { en: 'MMMM' }, fontsize: 100, fontcolor: '#FF0000', x: '(w-text_w)*0.9', y: 100 },
            },
          ],
        },
      ],
    } as unknown as TemplateDescriptor;
    const output = await render(descriptor);
    const row = execFileSync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-i',
        output,
        '-frames:v',
        '1',
        '-vf',
        'crop=2160:2:0:150',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgb24',
        '-',
      ],
      { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
    );
    const reds: number[] = [];

    for (let x = 0; x < 2160; x += 1) if (isRed([row[x * 3], row[x * 3 + 1], row[x * 3 + 2]])) reds.push(x);

    expect(reds.length).toBeGreaterThan(20);
    // Laid across the 2160 canvas the text starts past x=1500; across the 1280 letterboxed frame it would start near 1340.
    expect(Math.min(...reds)).toBeGreaterThan(1500);
  }, 300000);
});
