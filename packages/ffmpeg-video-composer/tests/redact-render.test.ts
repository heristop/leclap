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

// options.redact through real FFmpeg: the rect is pixelated in blocks of 16 capture pixels, the rest of the frame
// is the unredacted render, and a section without redact keeps its exact command.

const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../../packages/leclap-creative-kit/src/library');
const buildDir = testBuildDir('redact-render');
const footage = path.join(buildDir, 'fixtures', 'testsrc.mp4');
const [W, H] = [320, 180];
const RECT = { x: 40, y: 40, w: 120, h: 60 };

const config = {
  buildDir,
  assetsDir: libDir,
  currentLocale: 'en',
  audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
  videoConfig: { orientation: 'landscape', scale: `${W}:${H}` },
} as unknown as ProjectConfig;

function descriptor(options: Record<string, unknown> = {}): TemplateDescriptor {
  return {
    global: { orientation: 'landscape', musicEnabled: false, fps: 25 },
    sections: [{ name: 'shot', type: 'video', options: { duration: 1, videoUrl: footage, ...options } }],
  } as unknown as TemplateDescriptor;
}

async function render(d: TemplateDescriptor): Promise<{ frame: Buffer; commands: string }> {
  let manifest: RenderManifest | undefined;
  let failure: Error | undefined;
  const output = await compile(config, d, { onManifest: (m) => (manifest = m), onError: (e) => (failure = e) });

  if (!output) throw failure ?? new Error('render failed');

  const args = ['-v', 'error', '-ss', '0.5', '-i', output, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'];

  return {
    frame: execFileSync('ffmpeg', args, { maxBuffer: 1 << 26 }),
    commands: (manifest as RenderManifest).graph.commands.join('\n'),
  };
}

const at = (frame: Buffer, x: number, y: number): number => frame[y * W + x];

// Largest luma spread inside one block-sized cell whose corner is (x, y).
function spread(frame: Buffer, x: number, y: number, size = 16): number {
  const values = Array.from({ length: size * size }, (_, i) => at(frame, x + (i % size), y + Math.floor(i / size)));

  return Math.max(...values) - Math.min(...values);
}

function inside(x: number, y: number, margin: number): boolean {
  return x >= RECT.x - margin && x < RECT.x + RECT.w + margin && y >= RECT.y - margin && y < RECT.y + RECT.h + margin;
}

beforeAll(() => {
  fs.mkdirSync(path.dirname(footage), { recursive: true });
  const source = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=25:d=2`];
  execFileSync('ffmpeg', [...source, '-pix_fmt', 'yuv420p', footage]);
});

describe('options.redact on real frames', () => {
  it('validates cleanly', () => {
    const redact = [RECT];

    expect(new TemplateValidator().validateTemplate(descriptor({ redact })).errors ?? []).toEqual([]);
  });

  it('pixelates the rect in 16 px blocks and leaves the rest of the frame alone', async () => {
    const plain = await render(descriptor());
    const redacted = await render(descriptor({ redact: [RECT] }));
    const blocks = [0, 1, 2, 3].flatMap((row) => [0, 1, 2, 3, 4, 5, 6].map((col) => [col, row]));
    let outside = 0;

    // The unredacted picture has detail in those cells; the redacted one is flat in each.
    expect(Math.max(...blocks.map(([c, r]) => spread(plain.frame, RECT.x + c * 16, RECT.y + r * 16)))).toBeGreaterThan(
      40
    );

    for (const [col, row] of blocks.slice(0, 7 * 3)) {
      expect(spread(redacted.frame, RECT.x + col * 16, RECT.y + row * 16), `block ${col},${row}`).toBeLessThan(14);
    }

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        if (!inside(x, y, 16) && Math.abs(at(plain.frame, x, y) - at(redacted.frame, x, y)) > 12) outside++;
      }
    }

    // Two h264 encodes of one picture differ by a few noisy pixels; a leaked or shifted redaction differs by thousands.
    expect(outside).toBeLessThan(30);
    expect(redacted.commands).toContain('flags=neighbor');
  }, 240000);

  it('keeps the exact command of a section without redact', async () => {
    const plain = await render(descriptor());
    const empty = await render(descriptor({ redact: [] }));

    expect(empty.commands).toBe(plain.commands);
    expect(plain.commands).not.toContain('flags=neighbor');
  }, 240000);

  it('stops the render when a rect lies outside the capture', async () => {
    const outside = descriptor({ redact: [{ x: W, y: 0, w: 20, h: 20 }] });

    await expect(render(outside)).rejects.toThrow(/redact_outside_capture/);
  }, 240000);
});
