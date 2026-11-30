import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { getSample } from '@/samples';
import { TemplateValidator } from '@/services/TemplateValidator';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const libDir = path.resolve(here, '../../leclap-creative-kit/src/library');
const editorialDir = path.resolve(here, '../../../examples/motion-design/editorial');
const modes = ['masked-rise', 'word-stagger', 'highlight', 'blur-rise', 'split-slide', 'elastic-stagger'];
const width = 1280;
const height = 720;
const buildDirs: string[] = [];

afterAll(() => {
  for (const dir of buildDirs) fs.rmSync(dir, { recursive: true, force: true });
});

function readSample(mode: string): TemplateDescriptor {
  return JSON.parse(fs.readFileSync(path.join(editorialDir, `${mode}.json`), 'utf8')) as TemplateDescriptor;
}

async function render(mode: string): Promise<string> {
  const buildDir = testBuildDir(`editorial-${mode}`);
  buildDirs.push(buildDir);
  const projectConfig = {
    buildDir,
    assetsDir: libDir,
    currentLocale: 'en',
    audioConfig: { sampleRate: 44100, channelLayout: 'stereo' },
    videoConfig: { orientation: 'landscape', scale: '1280:720' },
    fields: {},
    userVideoPaths: {},
  } as unknown as ProjectConfig;
  const out = await compile(projectConfig, readSample(mode));

  if (!out) throw new Error(`${mode} did not compile`);

  return out;
}

/** One output frame as rgb24 rows. */
async function frameAt(filePath: string, atSeconds: number): Promise<Buffer> {
  const { stdout } = await execFileAsync(
    'ffmpeg',
    ['-ss', String(atSeconds), '-i', filePath, '-vframes', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'],
    { encoding: 'buffer', maxBuffer: width * height * 4 }
  );

  return stdout as unknown as Buffer;
}

function pixel(frame: Buffer, x: number, y: number): [number, number, number] {
  const offset = (y * width + x) * 3;

  return [frame[offset], frame[offset + 1], frame[offset + 2]];
}

/** The orange mark at 28 % over the #10141e ground: warm and dim, unlike the near-white type. */
function isMark([r, g, b]: [number, number, number]): boolean {
  return r > 60 && r < 120 && r - b > 25 && g < 90;
}

/** Leftmost and rightmost columns of the copy area holding a mark pixel. */
function markSpan(frame: Buffer): { left: number; right: number } {
  let left = width;
  let right = -1;

  for (let y = 190; y < 640; y++) {
    for (let x = 90; x < 1190; x++) {
      if (!isMark(pixel(frame, x, y))) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
    }
  }

  return { left, right };
}

function luma(frame: Buffer, x: number, y: number): number {
  const [r, g, b] = pixel(frame, x, y);

  return 0.299 * r + 0.587 * g + 0.114 * b;
}

/** Edge energy over ink mass: blur lowers it, a plain fade does not. */
function sharpness(frame: Buffer, box: { x: number; y: number; w: number; h: number }): number {
  const ground = luma(frame, 20, 20);
  let edges = 0;
  let ink = 0;

  for (let y = box.y + 1; y < box.y + box.h - 1; y++) {
    for (let x = box.x + 1; x < box.x + box.w - 1; x++) {
      const centre = luma(frame, x, y);
      const laplacian =
        4 * centre - luma(frame, x - 1, y) - luma(frame, x + 1, y) - luma(frame, x, y - 1) - luma(frame, x, y + 1);
      edges += Math.abs(laplacian);
      ink += Math.abs(centre - ground);
    }
  }

  return ink === 0 ? 0 : edges / ink;
}

describe('editorial type samples', () => {
  const validator = new TemplateValidator();

  for (const mode of modes) {
    it(`${mode} validates with no errors and no html_motion_* advisories`, () => {
      const descriptor = readSample(mode);

      expect(validator.validateTemplate(descriptor).errors ?? []).toEqual([]);
      expect(
        validator.getMotionWarnings(descriptor).filter((warning) => warning.code.startsWith('html_motion'))
      ).toEqual([]);
    });

    it(`${mode} is registered as a sample with the same id`, () => {
      const sample = getSample(`editorial-${mode}`);

      expect(sample.source).toBe(`examples/motion-design/editorial/${mode}.json`);
      expect(sample.category).toBe('typography');
      expect(sample.template).toEqual(readSample(mode));
    });
  }

  it('split-slide: every word lands on its own, in index order, from alternating sides', () => {
    type Track = Array<{ t: number; v: number }>;
    const input = readSample('split-slide').sections?.[0]?.inputs?.[0] as unknown as {
      html: string;
      motion: Record<string, { x: Track; opacity: Track }>;
    };
    const names = [...input.html.matchAll(/data-motion="(w\d)"/g)].map((found) => found[1]);

    expect(names).toEqual(['w0', 'w1', 'w2', 'w3', 'w4']);
    for (const [index, name] of names.entries()) {
      const track = input.motion[name];
      const start = Math.round(index * 0.133 * 1000) / 1000;

      expect(track.x[0]).toEqual({ t: start, v: index % 2 === 0 ? -48 : 48 });
      expect(track.x[1].t).toBeCloseTo(start + 0.733, 3);
      expect(track.x[1].v).toBe(0);
      expect(track.opacity[0].t).toBe(start);
    }
  });

  // The mark eases out (cubic) from 0.6 s to 1.2 s: half its width is drawn at about 0.72 s.
  it('highlight: the mark is half drawn at 0.72 s, from the word left edge', async () => {
    const out = await render('highlight');
    const full = markSpan(await frameAt(out, 2));
    const half = markSpan(await frameAt(out, 0.72));
    const fullWidth = full.right - full.left + 1;

    expect(fullWidth).toBeGreaterThan(80);
    expect(Math.abs(half.left - full.left)).toBeLessThanOrEqual(3);
    expect((half.right - half.left + 1) / fullWidth).toBeGreaterThan(0.4);
    expect((half.right - half.left + 1) / fullWidth).toBeLessThan(0.6);
  }, 180_000);

  it('blur-rise: the first word is sharp at 2 s and soft at 0.1 s', async () => {
    const out = await render('blur-rise');
    const box = { x: 100, y: 200, w: 240, h: 190 };
    const sharp = sharpness(await frameAt(out, 2), box);
    const soft = sharpness(await frameAt(out, 0.1), box);

    expect(sharp).toBeGreaterThan(0);
    expect(soft).toBeLessThan(sharp * 0.6);
  }, 180_000);
});
