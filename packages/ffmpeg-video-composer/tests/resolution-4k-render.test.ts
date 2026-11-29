import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// A real 4K render, a couple of seconds long: the frame is 3840x2160 at level 5.1, a 720p-authored title lands
// at the same place and relative size, and an html layer is drawn at 3x so its edge is as sharp as at 1080p.

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('resolution-4k-render');
const keepDir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-4k-'));

afterAll(() => fs.rmSync(keepDir, { recursive: true, force: true }));

// A white card with a 1 px-wide black stripe pattern in CSS px: its edges are what sharpness is measured on.
const card = {
  name: 'card',
  type: 'html',
  html: '<div class="c"><div class="s"></div></div>',
  css: '.c { width: 100%; height: 100%; background: #ffffff } .s { margin-left: 40px; width: 21px; height: 100%; background: #000000 }',
  width: 300,
  height: 100,
  options: { position: '700:400' },
};

const template = (global: Record<string, unknown>): TemplateDescriptor =>
  ({
    global: { musicEnabled: false, transition: { type: 'cut' }, ...global },
    sections: [
      {
        name: 'title',
        type: 'color_background',
        options: { backgroundColor: '#808080', duration: 1 },
        inputs: [card],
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

async function render(name: string, global: Record<string, unknown>) {
  const config = {
    buildDir,
    assetsDir: libDir,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: {},
  } as unknown as ProjectConfig;
  const captured: { error?: Error } = {};
  const output = await compile(config, template(global), { onError: (error) => (captured.error = error) });

  expect(captured.error?.message).toBeUndefined();
  expect(output).not.toBeNull();

  const kept = path.join(keepDir, `${name}.mp4`);

  fs.renameSync(output as string, kept);

  return kept;
}

function probe(file: string) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'stream=width,height,pix_fmt,level,profile', '-of', 'json', file],
    { encoding: 'utf8' }
  );

  return (JSON.parse(out).streams as Array<Record<string, unknown>>).find((stream) => stream.width) ?? {};
}

function gray(file: string, [width, height]: [number, number]): Uint8Array {
  return execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-i',
      file,
      '-frames:v',
      '1',
      '-vf',
      `scale=${width}:${height}:flags=neighbor,format=gray`,
      '-f',
      'rawvideo',
      '-',
    ],
    { maxBuffer: 256 * 1024 * 1024 }
  );
}

// The bounding box of the white pixels in the rows of the title and rule, as fractions of the frame.
function whiteBox(file: string, rows: [number, number]) {
  const { width, height } = probe(file) as { width: number; height: number };
  const raw = gray(file, [width, height]);
  const [from, to] = [Math.round(rows[0] * height), Math.round(rows[1] * height)];
  let [left, top, right, bottom] = [width, height, -1, -1];

  for (let y = from; y < to; y++) {
    for (let x = 0; x < width; x++) {
      if (raw[y * width + x] < 200) continue;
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

// Edge sharpness: the steepest horizontal step across the stripe's left edge, as a share of the card's contrast
// (1 = the white to black change happens between two neighbouring pixels). Upscaling a 2x raster to a 3x box
// spreads the step over several pixels; drawing at 3x keeps it.
function edgeStep(file: string): number {
  const { width, height } = probe(file) as { width: number; height: number };
  const raw = gray(file, [width, height]);
  const y = Math.round(height * (450 / 720));
  const startX = Math.round(width * (730 / 1280));
  let steepest = 0;

  for (let x = startX; x < startX + Math.round(width * (120 / 1280)); x++) {
    steepest = Math.max(steepest, Math.abs(raw[y * width + x + 1] - raw[y * width + x]));
  }

  return steepest / 255;
}

describe('4k render', () => {
  it('renders 3840x2160 yuv420p at level 5.1, a 720p-authored layout in the same place, and a sharp html edge', async () => {
    const low = await render('low', { resolution: '720p' });
    const full = await render('full', { resolution: '1080p' });
    const high = await render('high', { resolution: '4k' });
    const info = probe(high);

    expect(info.width).toBe(3840);
    expect(info.height).toBe(2160);
    expect(info.pix_fmt).toBe('yuv420p');
    expect(info.level).toBe(51);

    for (const rows of [
      [0.2, 0.5],
      [0.5, 0.6],
    ] as Array<[number, number]>) {
      const [a, b] = [whiteBox(low, rows), whiteBox(high, rows)];

      for (const key of ['left', 'top', 'width', 'height'] as const) {
        expect(Math.abs(a[key] - b[key]), `${key} ${rows.join('-')}: ${a[key]} vs ${b[key]}`).toBeLessThan(0.012);
      }
    }

    // Drawn at 3x the edge keeps its single-pixel step (0.76 when a 2x raster is stretched to the 3x box).
    expect(edgeStep(high)).toBeGreaterThan(0.95);
    expect(edgeStep(high)).toBeGreaterThanOrEqual(edgeStep(full));
  }, 900000);

  it('renders the square and portrait frames', async () => {
    const portrait = probe(await render('portrait', { orientation: 'portrait', resolution: '4k' }));
    const square = probe(await render('square', { orientation: 'square', resolution: '4k' }));

    expect([portrait.width, portrait.height]).toEqual([2160, 3840]);
    expect([square.width, square.height]).toEqual([2160, 2160]);
  }, 900000);
});
