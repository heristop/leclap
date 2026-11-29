import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// The output is tagged BT.709, so every colour the engine draws must be encoded with BT.709: a drawn
// #f96f99 box decodes back to #f96f99 (±2 per channel), not the #ff7f99 a BT.601 conversion gives. The
// recorded clip is only re-tagged, never converted: its pixels come out as they went in. Each case runs
// on the FFmpeg on PATH and, when installed, on ffmpeg-static (FFmpeg 6, the generation of the WASM core),
// because the two generations convert colours differently.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const clipDir = testBuildDir('colour-accuracy-clip');

const BOX = '#f96f99';
const CARD = '#9298fb';
const BACKGROUND = '#2e8b57';
const CLIP_COLOUR = '0x3080c0';

type Yuv = [number, number, number];

function staticFfmpeg(): string | null {
  try {
    const binary = createRequire(import.meta.url)('ffmpeg-static') as string | null;

    return binary && fs.existsSync(binary) ? binary : null;
  } catch {
    return null;
  }
}

// One pixel of the frame at `at`, as the stored Y, Cb, Cr samples (yuv420p, no conversion on the way out).
async function yuvAt(file: string, at: number, x: number, y: number): Promise<Yuv> {
  const size = ['-show_entries', 'stream=width,height', '-of', 'csv=p=0', file];
  const { stdout: probe } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...size]);
  const [width, height] = probe.trim().split(',').map(Number);
  const { stdout } = await execFileAsync(
    'ffmpeg',
    ['-v', 'error', '-ss', String(at), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 }
  );
  const frame = stdout as unknown as Buffer;
  const chroma = (y >> 1) * (width >> 1) + (x >> 1);

  return [frame[y * width + x], frame[width * height + chroma], frame[width * height * 1.25 + chroma]];
}

// BT.709 limited-range YCbCr → 8-bit RGB, computed here so no FFmpeg default takes part in the check.
function bt709Rgb([y, cb, cr]: Yuv): number[] {
  const luma = (y - 16) / 219;
  const u = (cb - 128) / 224;
  const v = (cr - 128) / 224;
  const r = luma + 1.5748 * v;
  const b = luma + 1.8556 * u;
  const g = (luma - 0.2126 * r - 0.0722 * b) / 0.7152;

  return [r, g, b].map((channel) => Math.round(Math.min(1, Math.max(0, channel)) * 255));
}

function rgbOf(hex: string): number[] {
  return [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
}

function expectColour(yuv: Yuv, hex: string): void {
  const decoded = bt709Rgb(yuv);
  const off = decoded.map((channel, i) => Math.abs(channel - rgbOf(hex)[i]));

  expect(Math.max(...off), `decoded ${JSON.stringify(decoded)} for ${hex}`).toBeLessThanOrEqual(2);
}

const drawbox = { type: 'drawbox', value: `x=760:y=120:w=240:h=160:color=${BOX}:t=fill` };
const card = {
  name: 'card',
  type: 'html',
  html: '<div class="card"></div>',
  css: `.card { display: flex; width: 100%; height: 100%; background: ${CARD} }`,
  width: 320,
  height: 200,
  options: { position: '160:160' },
};

function descriptor(): TemplateDescriptor {
  return {
    global: { orientation: 'landscape', musicEnabled: false, transition: { type: 'fade', duration: 0.4 } },
    sections: [
      {
        name: 'drawn',
        type: 'color_background',
        options: { backgroundColor: BACKGROUND, duration: 2 },
        inputs: [card],
        filters: [drawbox],
      },
      {
        name: 'recording',
        type: 'project_video',
        options: { muteSection: true, duration: 2 },
        inputs: [{ ...card, name: 'card_on_clip' }],
        filters: [drawbox],
      },
      {
        // A gradient between two stops of the same colour: it must match a solid fill of that colour.
        name: 'gradient',
        type: 'color_background',
        options: {
          backgroundColor: BACKGROUND,
          duration: 2,
          layers: [{ x: 0, y: 0, w: 1280, h: 720, gradient: { from: BOX, to: BOX, direction: 'vertical' } }],
        },
      },
    ],
  } as unknown as TemplateDescriptor;
}

const binaries = [{ name: 'ffmpeg on PATH' }, { name: 'ffmpeg-static', path: staticFfmpeg() }].filter(
  (binary) => !('path' in binary) || binary.path
);

let clip: string;
let clipPixel: Yuv;

beforeAll(async () => {
  fs.mkdirSync(clipDir, { recursive: true });
  clip = path.join(clipDir, 'recorded.mp4');
  const source = ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=${CLIP_COLOUR}:s=1280x720:d=3:r=30`];
  const tags = ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv'];

  await execFileAsync('ffmpeg', [...source, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...tags, clip]);
  clipPixel = await yuvAt(clip, 1, 640, 600);
}, 60_000);

afterAll(() => fs.rmSync(clipDir, { recursive: true, force: true }));

describe.each(binaries)('engine-drawn colours decode as BT.709 ($name)', (binary) => {
  const buildDir = testBuildDir(`colour-accuracy-${binary.name.replaceAll(' ', '-')}`);
  let output: string;

  beforeAll(async () => {
    const config = {
      buildDir,
      assetsDir: libDir,
      currentLocale: 'en',
      audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
      videoConfig: { orientation: 'landscape', scale: '1280:720' },
      fields: {},
      userVideoPaths: { recording: clip },
      ...('path' in binary && { ffmpegPath: binary.path }),
    } as unknown as ProjectConfig;
    const compiled = await compile(config, descriptor());

    if (!compiled) throw new Error('the colour template should compile');

    output = compiled;
  }, 240_000);

  afterAll(() => fs.rmSync(buildDir, { recursive: true, force: true }));

  it('draws the box, the html card and the background in their authored colours', async () => {
    expectColour(await yuvAt(output, 0.8, 880, 200), BOX);
    expectColour(await yuvAt(output, 0.8, 320, 260), CARD);
    expectColour(await yuvAt(output, 0.8, 640, 600), BACKGROUND);
  }, 60_000);

  it('draws the same colours over the recorded clip and leaves the clip pixels as recorded', async () => {
    expectColour(await yuvAt(output, 3, 880, 200), BOX);
    expectColour(await yuvAt(output, 3, 320, 260), CARD);

    const pixel = await yuvAt(output, 3, 640, 600);

    expect(
      pixel.map((sample, i) => Math.abs(sample - clipPixel[i])).every((gap) => gap <= 1),
      `clip ${pixel.join(',')}`
    ).toBe(true);
  }, 60_000);

  it('draws a gradient background in its authored colour, like a solid fill of the same hex', async () => {
    expectColour(await yuvAt(output, 4.5, 640, 360), BOX);
  }, 60_000);

  it('tags the output BT.709, limited range', async () => {
    const tags = ['-show_entries', 'stream=color_space,color_range', '-of', 'csv=p=0', output];
    const { stdout } = await execFileAsync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...tags]);

    expect(stdout.trim()).toBe('tv,bt709');
  }, 30_000);
});
