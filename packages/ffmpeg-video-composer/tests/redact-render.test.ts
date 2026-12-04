import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type { RenderManifest } from '@/core/determinism/manifest';
import { TemplateValidator } from '@/services/TemplateValidator';
import { testBuildDir } from './fixtures/build-dir';

// options.redact through real FFmpeg, on the walkthrough's shapes: a 1280x720 capture drawn into a 640-wide frame
// (cover, fit off with its own scale + pad, letterbox in a taller frame), with and without an image input. Every
// block of the outward rect must be flat and equal the plain render's block average; the rest of the frame must
// not change.

const here = path.dirname(fileURLToPath(import.meta.url));
const library = path.resolve(here, '../../leclap-creative-kit/src/library');
const buildDir = testBuildDir('redact-render');
const footage = path.join(buildDir, 'fixtures', 'testsrc.mp4');
const [CW, CH] = [1280, 720];
const BLOCK = 16;
const INSET = 2;

interface Shape {
  frame: { w: number; h: number };
  options: Record<string, unknown>;
  filters?: Array<{ type: string; value: string }>;
  inputs?: unknown[];
}

const card = {
  name: 'card',
  type: 'image',
  url: 'backgrounds/cafe-table.jpg',
  options: { position: '10:10', scale: '80:40' },
};
const FIT_OFF_FILTERS = [
  { type: 'scale', value: '640:360:force_original_aspect_ratio=decrease' },
  { type: 'pad', value: '640:480:(ow-iw)/2:(oh-ih)/2' },
];

const SHAPES: Record<string, Shape> = {
  native: { frame: { w: 1280, h: 720 }, options: {} },
  cover: { frame: { w: 640, h: 360 }, options: {} },
  'cover with an input': { frame: { w: 640, h: 360 }, options: {}, inputs: [card] },
  'fit off, scale + pad, with an input': {
    frame: { w: 640, h: 480 },
    options: { fit: 'off' },
    filters: FIT_OFF_FILTERS,
    inputs: [card],
  },
  'letterbox in a taller frame': { frame: { w: 640, h: 480 }, options: { fit: 'letterbox' } },
};

const RECTS: Record<string, { x: number; y: number; w: number; h: number }> = {
  block: { x: 400, y: 200, w: 400, h: 240 },
  'odd, on the capture edge': { x: 1101, y: 601, w: 179, h: 119 },
  'thin line': { x: 301, y: 101, w: 200, h: 20 },
};

function descriptor(shape: Shape, redact?: unknown): TemplateDescriptor {
  return {
    global: { orientation: 'landscape', musicEnabled: false, fps: 25 },
    sections: [
      {
        name: 'shot',
        type: 'video',
        options: { duration: 1, videoUrl: footage, ...shape.options, ...(redact ? { redact } : {}) },
        ...(shape.filters ? { filters: shape.filters } : {}),
        ...(shape.inputs ? { inputs: shape.inputs } : {}),
      },
    ],
  } as unknown as TemplateDescriptor;
}

async function render(shape: Shape, redact?: unknown): Promise<{ frame: Buffer; commands: string }> {
  const { w, h } = shape.frame;
  const config = {
    buildDir,
    assetsDir: library,
    currentLocale: 'en',
    qualityTier: 'high',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: `${w}:${h}` },
  } as unknown as ProjectConfig;
  let manifest: RenderManifest | undefined;
  let failure: Error | undefined;
  const output = await compile(config, descriptor(shape, redact), {
    onManifest: (m) => (manifest = m),
    onError: (e) => (failure = e),
  });

  if (!output) throw failure ?? new Error('render failed');

  const args = ['-v', 'error', '-ss', '0.5', '-i', output, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'];

  return {
    frame: execFileSync('ffmpeg', args, { maxBuffer: 1 << 27 }),
    commands: (manifest as RenderManifest).graph.commands.join('\n'),
  };
}

// Where the capture lands in the frame: the uniform scale and the offset of the picture (centred bars).
function placement(shape: Shape): { scale: number; dx: number; dy: number } {
  const scale = shape.frame.w / CW;

  return { scale, dx: 0, dy: (shape.frame.h - CH * scale) / 2 };
}

interface Cell {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

// The 16-capture-pixel blocks of the outward rect, as frame pixel boxes shrunk by 2 pixels against the scaler's ringing across a block edge.
function cells(shape: Shape, rect: { x: number; y: number; w: number; h: number }): Cell[] {
  const { scale, dx, dy } = placement(shape);
  const ox = Math.floor(rect.x / 2) * 2;
  const oy = Math.floor(rect.y / 2) * 2;
  const right = Math.min(CW, Math.ceil((rect.x + rect.w) / 2) * 2);
  const bottom = Math.min(CH, Math.ceil((rect.y + rect.h) / 2) * 2);
  const result: Cell[] = [];

  for (let y = oy; y < bottom; y += BLOCK) {
    for (let x = ox; x < right; x += BLOCK) {
      const [x1, y1] = [Math.min(x + BLOCK, right), Math.min(y + BLOCK, bottom)];

      result.push({
        x0: Math.ceil(x * scale + dx) + INSET,
        y0: Math.ceil(y * scale + dy) + INSET,
        x1: Math.floor(x1 * scale + dx) - INSET,
        y1: Math.floor(y1 * scale + dy) - INSET,
      });
    }
  }

  return result.filter((cell) => cell.x1 - cell.x0 >= 2 && cell.y1 - cell.y0 >= 2);
}

function values(frame: Buffer, width: number, cell: Cell): number[] {
  const result: number[] = [];

  for (let y = cell.y0; y < cell.y1; y++) for (let x = cell.x0; x < cell.x1; x++) result.push(frame[y * width + x]);

  return result;
}

const mean = (list: number[]): number => list.reduce((sum, v) => sum + v, 0) / list.length;

// The largest distance of a pixel of the cell from `centre`: a flat block sits within encoder noise of its average.
const reach = (list: number[], centre: number): number => Math.max(...list.map((v) => Math.abs(v - centre)));

beforeAll(() => {
  fs.mkdirSync(path.dirname(footage), { recursive: true });
  const source = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${CW}x${CH}:r=25:d=2,noise=alls=90:allf=t`];
  execFileSync('ffmpeg', [...source, '-pix_fmt', 'yuv420p', '-crf', '12', footage]);
});

describe('options.redact on real frames', () => {
  it('validates cleanly', () => {
    const redact = [RECTS.block];

    expect(new TemplateValidator().validateTemplate(descriptor(SHAPES.cover, redact)).errors ?? []).toEqual([]);
  });

  for (const [shapeName, shape] of Object.entries(SHAPES)) {
    for (const [rectName, rect] of Object.entries(RECTS)) {
      it(`${shapeName}: ${rectName}`, async () => {
        const plain = await render(shape);
        const redacted = await render(shape, [rect]);
        const grid = cells(shape, rect);
        const width = shape.frame.w;
        const average = grid.map((cell) => mean(values(plain.frame, width, cell)));
        const detail = grid.map((cell, i) => reach(values(plain.frame, width, cell), average[i]));

        expect(redacted.commands).toContain('flags=neighbor');
        expect(grid.length).toBeGreaterThan(0);
        // The source has detail under the rect (otherwise flatness proves nothing).
        expect(Math.max(...detail)).toBeGreaterThan(35);

        for (const [i, cell] of grid.entries()) {
          const own = values(redacted.frame, width, cell);

          // Flat (encoder noise aside) and on the plain picture's local average (an area average over a block
          // that does not divide the rect is offset by a few pixels).
          expect(reach(own, mean(own)), `cell ${i} flat`).toBeLessThan(16);
          expect(Math.abs(mean(own) - average[i]), `cell ${i} average`).toBeLessThan(40);
        }
      }, 240000);
    }
  }

  it('leaves the rest of the frame alone', async () => {
    const shape = SHAPES['cover with an input'];
    const plain = await render(shape);
    const redacted = await render(shape, [RECTS.block]);
    const { w, h } = shape.frame;
    const [x0, y0, x1, y1] = [200 - 16, 100 - 16, 400 + 16, 220 + 16];
    let total = 0;
    let count = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = x >= x0 && x < x1 && y >= y0 && y < y1;

        if (inside) continue;

        total += Math.abs(plain.frame[y * w + x] - redacted.frame[y * w + x]);
        count++;
      }
    }

    // Two h264 encodes of one noisy picture differ by encoder noise only.
    expect(total / count).toBeLessThan(3);
  }, 240000);

  it('keeps the exact command of a section without redact', async () => {
    const plain = await render(SHAPES.cover);
    const empty = await render(SHAPES.cover, []);

    expect(empty.commands).toBe(plain.commands);
    expect(plain.commands).not.toContain('flags=neighbor');
  }, 240000);

  it('stops the render when a rect lies outside the capture', async () => {
    await expect(render(SHAPES.cover, [{ x: CW, y: 0, w: 20, h: 20 }])).rejects.toThrow(/redact_outside_capture/);
  }, 240000);
});
