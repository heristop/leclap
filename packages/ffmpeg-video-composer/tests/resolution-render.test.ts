import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// A real render at each resolution: the frame is the size asked for, and a title typed in 720p pixels
// lands at the same place and the same relative size at 1080p (global.resolution, core/resolution-pixels.ts).

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('resolution-render');
const keepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-resolution-'));

afterAll(() => fs.rmSync(keepDir, { recursive: true, force: true }));

const card = {
  name: 'card',
  type: 'html',
  html: '<div class="c"></div>',
  css: '.c { width: 100%; height: 100%; background: #ffffff }',
  width: 300,
  height: 150,
  options: { position: '700:400' },
};

const template = (global: Record<string, unknown>, inputs: unknown[] = []): TemplateDescriptor =>
  ({
    global: { musicEnabled: false, transition: { type: 'cut' }, ...global },
    sections: [
      {
        name: 'title',
        type: 'color_background',
        options: { backgroundColor: '#000000', duration: 1 },
        inputs,
        filters: [
          {
            type: 'drawtext',
            values: {
              text: { en: 'LECLAP' },
              fontfile: 'BebasNeue.ttf',
              fontsize: 120,
              fontcolor: '#FFFFFF',
              x: 160,
              y: 200,
            },
          },
          { type: 'drawbox', values: { x: 160, y: 380, w: 300, h: 10, color: '#FFFFFF', t: 'fill' } },
        ],
      },
    ],
  }) as unknown as TemplateDescriptor;

async function render(
  name: string,
  global: Record<string, unknown>,
  videoConfig: Record<string, unknown> = {},
  inputs: unknown[] = []
) {
  const config = {
    buildDir,
    assetsDir: libDir,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig,
  } as unknown as ProjectConfig;
  const captured: { error?: Error } = {};
  const output = await compile(config, template(global, inputs), { onError: (error) => (captured.error = error) });

  expect(captured.error?.message).toBeUndefined();
  expect(output).not.toBeNull();

  const kept = path.join(keepDir, `${name}.mp4`);

  fs.renameSync(output as string, kept);

  return kept;
}

function size(file: string): [number, number] {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file], {
    encoding: 'utf8',
  });
  const [width, height] = out.trim().split(',').map(Number);

  return [width, height];
}

// The bounding box of the bright pixels of one frame, as fractions of the frame, with the glyph row only
// (rows above the rule), so the title and the rule are measured apart.
function brightBox(file: string, [width, height]: [number, number], rows: [number, number]) {
  const raw = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'format=gray', '-f', 'rawvideo', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  const [from, to] = [Math.round(rows[0] * height), Math.round(rows[1] * height)];
  let [left, top, right, bottom] = [width, height, -1, -1];

  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      if (raw[y * width + x] < 128) continue;
      [left, top, right, bottom] = [Math.min(left, x), Math.min(top, y), Math.max(right, x), Math.max(bottom, y)];
    }
  }

  return {
    left: left / width,
    top: top / height,
    width: (right - left + 1) / width,
    height: (bottom - top + 1) / height,
  };
}

describe('global.resolution renders', () => {
  it('renders the frame the resolution names, for every orientation', async () => {
    const cases: Array<[Record<string, unknown>, [number, number]]> = [
      [{}, [1280, 720]],
      [{ resolution: '1080p' }, [1920, 1080]],
      [{ orientation: 'portrait', resolution: '1080p' }, [1080, 1920]],
      [{ orientation: 'square' }, [1080, 1080]],
      [{ orientation: 'square', resolution: '720p' }, [720, 720]],
    ];

    for (const [index, [global, expected]] of cases.entries()) {
      expect(size(await render(`size-${index}`, global))).toEqual(expected);
    }
  }, 600000);

  it('keeps a 720p-authored title at the same place and relative size at 1080p', async () => {
    const low = await render('low', { resolution: '720p' });
    const high = await render('high', { resolution: '1080p' });
    const [lowBox, highBox] = [brightBox(low, size(low), [0.2, 0.5]), brightBox(high, size(high), [0.2, 0.5])];
    const [lowRule, highRule] = [brightBox(low, size(low), [0.5, 0.6]), brightBox(high, size(high), [0.5, 0.6])];
    const near = (a: number, b: number) => Math.abs(a - b) < 0.012;

    expect(size(high)).toEqual([1920, 1080]);
    for (const key of ['left', 'top', 'width', 'height'] as const) {
      expect(near(lowBox[key], highBox[key]), `title ${key}: ${lowBox[key]} vs ${highBox[key]}`).toBe(true);
      expect(near(lowRule[key], highRule[key]), `rule ${key}: ${lowRule[key]} vs ${highRule[key]}`).toBe(true);
    }
  }, 600000);

  it('draws an html layer in its authored CSS box, grown with the frame', async () => {
    const low = await render('card-low', { resolution: '720p' }, {}, [card]);
    const high = await render('card-high', { resolution: '1080p' }, {}, [card]);
    // Below the title rule, so only the card is bright.
    const crop = (file: string) => brightBox(file, size(file), [0.55, 0.9]);
    const [lowBox, highBox] = [crop(low), crop(high)];
    const near = (a: number, b: number) => Math.abs(a - b) < 0.012;

    for (const key of ['top', 'width', 'height'] as const) {
      expect(near(lowBox[key], highBox[key]), `card ${key}: ${lowBox[key]} vs ${highBox[key]}`).toBe(true);
    }
    expect(Math.abs(highBox.width - 300 / 1280)).toBeLessThan(0.012);
  }, 600000);

  it('lets a host-set videoConfig.scale win over the descriptor resolution', async () => {
    expect(size(await render('host', { resolution: '1080p' }, { scale: '640:360' }))).toEqual([640, 360]);
  }, 600000);
});
