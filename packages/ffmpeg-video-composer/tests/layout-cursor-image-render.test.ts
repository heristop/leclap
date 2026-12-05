import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Filter } from '@/core/types';
import { layoutToFilters } from '@/editor/presets/layout';
import { renderFilterGraph } from '@/editor/utils/filter-graph';
import { generatedImage } from '@/editor/presets/generated-images';
import { buildPinnedImageSource } from '@/editor/utils/input-sources';
import { encodePng } from '@/editor/presets/png-encode';
import { walkthroughPlace } from '@/core/layout/walkthrough-geometry';
import { WalkthroughLayoutSchema } from '@/schemas/layout-walkthrough.schemas';

// A project's own cursor image through real FFmpeg (#260): a 32 px PNG, a red square inset by 4 px, its hotspot on the
// square's corner. The image becomes the grid sprite once (scaled, padded, over its shadow), the leg crops and scales
// it per frame, and the hotspot lands where the track says, with the soft shadow under the square. The image sits under a
// `%d` name beside a blue `pen0.png`: read through its pinned `-i` (buildPinnedImageSource), FFmpeg reads the literal
// file, never the image2 sequence beside it.

const require = createRequire(import.meta.url);
const ffmpeg: string = require('ffmpeg-static');
const FRAME = { w: 1280, h: 720 };
const FPS = 25;
const DURATION = 2;
const CAPTURE = { w: 640, h: 480 };
const IMAGE = 32;
const INSET = 4;
const TRACK = {
  version: 1,
  size: [CAPTURE.w, CAPTURE.h],
  events: [{ t: 0.4, x: 200, y: 150, type: 'move' }],
};

function squarePng(): Uint8Array {
  const data = new Uint8Array(IMAGE * IMAGE * 4);

  for (let y = INSET; y < IMAGE - INSET; y++) {
    for (let x = INSET; x < IMAGE - INSET; x++) data.set([230, 20, 20, 255], (y * IMAGE + x) * 4);
  }

  return encodePng({ width: IMAGE, height: IMAGE, channels: 4, data });
}

// A 64 px opaque blue square: what FFmpeg would draw if it read `pen%d.png` as the sequence pen0.png, pen1.png...
function bluePng(): Uint8Array {
  const data = new Uint8Array(64 * 64 * 4);

  for (let i = 0; i < 64 * 64; i++) data.set([20, 20, 230, 255], i * 4);

  return encodePng({ width: 64, height: 64, channels: 4, data });
}

type Rgb = [number, number, number];

describe('walkthrough cursor image, real render', () => {
  let dir = '';
  const layout = WalkthroughLayoutSchema.parse({
    type: 'walkthrough',
    source: 'capture.mp4',
    geometry: { padding: 32, top: 152, bottom: 124 },
    cursor: { track: TRACK, idle: false, size: 2, skin: { image: 'pen%d.png', hotspot: [INSET, INSET] } },
  });
  const inputs: Array<{ key: string; args: string[]; hold: boolean }> = [];
  const env = {
    width: FRAME.w,
    height: FRAME.h,
    fps: FPS,
    duration: DURATION,
    self: 'walkthrough',
    sections: [],
    sizes: [CAPTURE],
    color: (c: string) => c,
  };
  let graph = '';

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'wlk-cursor-image-'));
    execFileSync(ffmpeg, [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      `color=white:s=${CAPTURE.w}x${CAPTURE.h}:r=${FPS}:d=${DURATION}`,
      '-pix_fmt',
      'yuv420p',
      join(dir, 'capture.mp4'),
    ]);
    writeFileSync(join(dir, 'pen%d.png'), squarePng());
    writeFileSync(join(dir, 'pen0.png'), bluePng());
    inputs.push({ key: 'wlk_0', args: ['-i', join(dir, 'capture.mp4')], hold: false });

    const [filter] = layoutToFilters(layout, {
      ...env,
      images: { 'pen%d.png': { path: join(dir, 'pen%d.png'), width: IMAGE, height: IMAGE, type: 'png' } },
      input: (key, source) => {
        if (key === 'wlk_0') return 'input:wlk_0';

        if (!('url' in source)) return null;

        const generated = generatedImage(source.url);
        const path = generated ? join(dir, generated.name) : source.url;

        if (generated) writeFileSync(path, generated.produce());

        const args = source.image ? buildPinnedImageSource(path, source.image).split(' ') : ['-i', path];

        inputs.push({ key, args, hold: Boolean(source.hold) });

        return `input:${key}`;
      },
    });
    const text = (f: Filter): string => (f.value === undefined ? f.type : `${f.type}=${f.value}`);

    graph = renderFilterGraph(
      filter.graph ?? [],
      text,
      (key) => {
        const index = inputs.findIndex((input) => input.key === key);

        return index === -1 ? undefined : index + 1;
      },
      (key) => (inputs.find((input) => input.key === key)?.hold ? { hold: true } : undefined)
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function pixel(t: number, x: number, y: number): Rgb {
    const out = execFileSync(
      ffmpeg,
      [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=0x14141f:s=${FRAME.w}x${FRAME.h}:r=${FPS}:d=${DURATION}`,
        ...inputs.flatMap((input) => input.args),
        '-filter_complex',
        `[0:v]${graph},select='eq(n\\,${Math.round(t * FPS)})',format=rgb24,crop=1:1:${x}:${y}`,
        '-frames:v',
        '1',
        '-f',
        'rawvideo',
        '-',
      ],
      { maxBuffer: 1 << 20 }
    );

    return [out[0], out[1], out[2]];
  }

  const place = walkthroughPlace(layout, env);
  const fit = place.fit as NonNullable<typeof place.fit>;
  const hotspot = {
    x: Math.round(place.rect.x + fit.x + 200 * fit.scale),
    y: Math.round(place.rect.y + fit.y + 150 * fit.scale),
  };
  // The image is drawn with its longer side at the cursor height; the square spans 24 of its 32 px.
  const height = Math.min(192, Math.max(18, 28 * 2 * fit.scale));
  const square = Math.round((height * (IMAGE - 2 * INSET)) / IMAGE);
  const red = (rgb: Rgb) => rgb[0] > 180 && rgb[1] < 90 && rgb[2] < 90;
  const white = (rgb: Rgb) => rgb.every((c) => c > 235);
  const shade = (rgb: Rgb) => rgb.every((c) => c < 235) && Math.max(...rgb) - Math.min(...rgb) < 12;

  it('draws the image body just below and right of the hotspot, and nothing up and left of it', () => {
    expect(red(pixel(1, hotspot.x + 3, hotspot.y + 3))).toBe(true);
    expect(red(pixel(1, hotspot.x + square - 4, hotspot.y + square - 4))).toBe(true);
    expect(white(pixel(1, hotspot.x - 4, hotspot.y - 4))).toBe(true);
  });

  it('draws the soft grey shadow under the image, not beside it', () => {
    expect(shade(pixel(1, hotspot.x + square / 2, hotspot.y + square + 1))).toBe(true);
    expect(white(pixel(1, hotspot.x + square / 2, hotspot.y + square + 12))).toBe(true);
  });

  it('shows the plain capture before the first move', () => {
    expect(white(pixel(0.1, hotspot.x + 3, hotspot.y + 3))).toBe(true);
  });
});
