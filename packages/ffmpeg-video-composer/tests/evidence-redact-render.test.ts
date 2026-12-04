import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { expandSectionsSafe } from '@/core/expand-sections';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';

// The `redact` of an evidence viewport through the packaged `evidence` shell and real FFmpeg: a walkthrough and a
// comparison are rendered with and without a rect on a detailed capture (never a hand-built section, so the
// probe path of the real captures is the one under test). Inside the changed region the redacted frame is made of
// flat blocks; everywhere else, and on the pane left alone, it equals the unredacted frame.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const FRAME = { w: 1280, h: 720 };
// Over the noisy checkerboard and the diagonal band of testsrc2, where pixelating changes the picture.
const RECT = { x: 400, y: 310, w: 160, h: 140 };
// A capture of 640x480 fitted in a 592x444 pane (comparison) or in the 1216x444 area of a walkthrough, at 0.925.
const SCALE = 592 / 640;
const PANE_AT = { compare: { x: 656, y: 152 }, walkthrough: { x: 344, y: 152 } };
// Lossy encoding moves pixels a little everywhere once any pixel of the picture changes: only a bigger move counts.
const STRONG = 20;
const MARGIN = 12;
const AT = 1.7;

type Bag = Record<string, any>;

const partials = fs
  .readdirSync(path.join(kit, 'partials'))
  .filter((file) => file.endsWith('.json'))
  .map((file) => ({
    id: file.replace(/\.json$/, ''),
    ...(JSON.parse(fs.readFileSync(path.join(kit, 'partials', file), 'utf8')) as Bag),
  }));

const BASE: Bag = {
  ticket: 'SHOP-123',
  summary: 'Add to cart becomes a primary button that opens the cart',
  intro: { headline: 'MAKE ADD TO CART OBVIOUS' },
  outro: { headline: 'REVIEW THE CART DRAWER', subtitle: 'Button contrast first' },
  fps: 5,
  transition: { type: 'cut' },
  cards: { introDuration: 1, outroDuration: 1 },
  motion: { hold: 0.6 },
};

function compare(before: string, after: string, redact?: Bag[]): Bag {
  const side = (capture: string, title: string): Bag => ({ capture, pane: { title } });

  return {
    ...BASE,
    viewports: [
      {
        name: 'desktop',
        width: 640,
        height: 480,
        clipSeconds: 1.2,
        freeze: { at: 0.6 },
        sides: [side(before, 'Before'), { ...side(after, 'After'), ...(redact && { redact }) }],
      },
    ],
  };
}

function walkthrough(source: string, redact?: Bag[]): Bag {
  return {
    ...BASE,
    viewports: [
      {
        name: 'tour',
        mode: 'walkthrough',
        width: 640,
        height: 480,
        clipSeconds: 1.2,
        steps: [{ at: 0.3, text: 'Look here' }],
        sides: [{ capture: source, ...(redact && { redact }) }],
      },
    ],
  };
}

function expand(content: Bag): Bag {
  const descriptor = JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence/evidence.json'), 'utf8'));
  const result = expandSectionsSafe({ ...descriptor, partials }, content, { project: { name: 'Shop' } });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

describe('evidence redact: real renders', () => {
  const buildDir = testBuildDir('evidence-redact');

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  // Rendered the way `leclap render evidence` binds a content file: each capture is a real path, bound as a
  // `--video` source and a trusted file, so the engine probes it.
  async function frame(build: (before: string, after: string) => Bag, name: string): Promise<Buffer> {
    const dir = path.join(buildDir, name);
    const captures = { before: path.join(dir, 'before.mp4'), after: path.join(dir, 'after.mp4') };
    const config = {
      buildDir: dir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: { [captures.before]: captures.before, [captures.after]: captures.after },
      trustedFiles: Object.values(captures),
    };

    await fs.promises.mkdir(dir, { recursive: true });

    for (const [source, file] of [
      ['testsrc2', captures.before],
      ['testsrc2', captures.after],
    ]) {
      const input = `${source}=size=640x480:rate=30`;

      await execFileAsync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        input,
        '-t',
        '2',
        '-pix_fmt',
        'yuv420p',
        file,
      ]);
    }

    const output = await compile(
      config as unknown as ProjectConfig,
      expand(build(captures.before, captures.after)) as unknown as TemplateDescriptor
    );

    expect(output, `${name} should render`).not.toBeNull();

    const args = ['-v', 'error', '-ss', String(AT), '-i', output as string, '-frames:v', '1'];
    const { stdout } = await execFileAsync('ffmpeg', [...args, '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], {
      encoding: 'buffer',
      maxBuffer: 64 * 1024 * 1024,
    });

    expect(stdout.length).toBe(FRAME.w * FRAME.h);

    return stdout;
  }

  interface Box {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  }

  // Where the capture rect lands in the video frame, for the pane that starts at `origin`.
  function frameBox(origin: { x: number; y: number }): Box {
    return {
      x0: Math.round(origin.x + RECT.x * SCALE),
      y0: Math.round(origin.y + RECT.y * SCALE),
      x1: Math.round(origin.x + (RECT.x + RECT.w) * SCALE),
      y1: Math.round(origin.y + (RECT.y + RECT.h) * SCALE),
    };
  }

  // How many pixels moved strongly between two frames, inside and outside the box (with a margin for the rounding
  // and the scaler's edge).
  function strongChanges(a: Buffer, b: Buffer, box: Box): { inside: number; outside: number } {
    const counts = { inside: 0, outside: 0 };

    for (let i = 0; i < a.length; i++) {
      if (Math.abs(a[i] - b[i]) < STRONG) continue;

      const x = i % FRAME.w;
      const y = Math.floor(i / FRAME.w);
      const within = x >= box.x0 - MARGIN && x <= box.x1 + MARGIN && y >= box.y0 - MARGIN && y <= box.y1 + MARGIN;

      counts[within ? 'inside' : 'outside']++;
    }

    return counts;
  }

  // The detail of a box: the summed step between horizontal neighbours. Blocks of flat colour have almost none.
  function detail(data: Buffer, box: Box): number {
    let sum = 0;

    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x < box.x1; x++) sum += Math.abs(data[y * FRAME.w + x] - data[y * FRAME.w + x + 1]);
    }

    return sum;
  }

  function expectPixelatedAt(plain: Buffer, redacted: Buffer, origin: { x: number; y: number }): void {
    const want = frameBox(origin);
    const { inside, outside } = strongChanges(plain, redacted, want);

    expect(inside).toBeGreaterThan(200);
    // The rest of the frame (the other pane, the labels, the header) keeps its picture: only the encoder's own
    // noise moves a few edge pixels once anything in the picture changes.
    expect(outside * 50).toBeLessThan(inside);
    // And the region lost most of its detail: it is made of blocks.
    expect(detail(redacted, want)).toBeLessThan(detail(plain, want) * 0.5);
  }

  it('pixelates the region of a walkthrough capture and nothing else', async () => {
    const plain = await frame((before) => walkthrough(before), 'walk-plain');
    const redacted = await frame((before) => walkthrough(before, [RECT]), 'walk-redacted');

    expectPixelatedAt(plain, redacted, PANE_AT.walkthrough);
  }, 600_000);

  it('pixelates the region of one comparison pane and leaves the other pane alone', async () => {
    const plain = await frame((before, after) => compare(before, after), 'cmp-plain');
    const redacted = await frame((before, after) => compare(before, after, [RECT]), 'cmp-redacted');

    // Side 1 is the right-hand pane; the left pane keeps its picture (the same capture, unredacted).
    expectPixelatedAt(plain, redacted, PANE_AT.compare);
  }, 600_000);
});
