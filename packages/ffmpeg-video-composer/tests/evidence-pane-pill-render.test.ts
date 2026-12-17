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

// The pane pill of the evidence comparison (default placement) is an html layer: through the packaged partial and
// real FFmpeg, the pill sits 16 px above its pane at the pane's left edge, as the drawtext pill of the comparison
// layout did, and the chip one gap to its right with its capitals on the label's baseline.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');

type Bag = Record<string, any>;
type Rgb = [number, number, number];

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const partials = fs
  .readdirSync(path.join(kit, 'partials'))
  .filter((file) => file.endsWith('.json'))
  .map((file) => ({
    id: file.replace(/\.json$/, ''),
    ...(JSON.parse(fs.readFileSync(path.join(kit, 'partials', file), 'utf8')) as Bag),
  }));

// Flat colours a pixel test can tell apart: a black surface, grey captures, a pure red pill with black copy, a
// white chip. Capitals only, so the bottom of the ink is the baseline.
const LOOK: Bag = {
  header: false,
  text: false,
  callout: false,
  highlight: false,
  holdAt: null,
  surface: '#000000',
  letterbox: '#808080',
  before: '#ff0000',
  after: '#ff0000',
  labelInk: '#000000',
  chipInk: '#ffffff',
  beforeBadge: 'BEFORE',
  afterBadge: 'AFTER',
  beforeChip: 'MERGE BASE',
  afterChip: 'THIS BRANCH',
};

const VIEWS = {
  landscape: { frame: { w: 1280, h: 720 }, variant: undefined, pane: { x: 32, y: 152 } },
  portrait: { frame: { w: 720, h: 1280 }, variant: 'portrait', pane: { x: 32, y: 168 } },
} as const;

function descriptor(view: keyof typeof VIEWS, captures: { before: string; after: string }, extra: Bag): Bag {
  const { variant } = VIEWS[view];
  const result = expandSectionsSafe({
    partials,
    global: { orientation: view, musicEnabled: false, fps: 5 },
    sections: [
      {
        type: 'partial',
        ref: 'evidence-comparison',
        prefix: 'e_',
        ...(variant && { variant }),
        variables: { ...LOOK, duration: 1, beforeSource: captures.before, afterSource: captures.after, ...extra },
      },
    ],
  } as never);

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, ...rest } = result.data as Bag;

  return rest;
}

describe('evidence pane pill: real renders', () => {
  const buildDir = testBuildDir('evidence-pane-pill');

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  async function frame(view: keyof typeof VIEWS, name: string, extra: Bag = {}): Promise<Buffer> {
    const dir = path.join(buildDir, name);
    const captures = { before: path.join(dir, 'before.mp4'), after: path.join(dir, 'after.mp4') };
    const config = {
      buildDir: dir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: { [captures.before]: captures.before, [captures.after]: captures.after },
      trustedFiles: Object.values(captures),
    };
    const size = view === 'landscape' ? '640x480' : '480x1040';

    await fs.promises.mkdir(dir, { recursive: true });

    for (const file of Object.values(captures)) {
      const input = `color=c=#808080:size=${size}:rate=5`;

      await execFileAsync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', input, '-t', '1.5'].concat(file));
    }

    const output = await compile(
      config as unknown as ProjectConfig,
      descriptor(view, captures, extra) as unknown as TemplateDescriptor
    );

    expect(output, `${name} should render`).not.toBeNull();

    const { w, h } = VIEWS[view].frame;
    const args = ['-v', 'error', '-ss', '0.5', '-i', output as string, '-frames:v', '1'];
    const { stdout } = await execFileAsync('ffmpeg', [...args, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], {
      encoding: 'buffer',
      maxBuffer: 64 * 1024 * 1024,
    });

    expect(stdout.length).toBe(w * h * 3);

    return stdout;
  }

  // The bounding box of the pixels `match` picks inside `within`.
  function boxOf(data: Buffer, width: number, within: Box, match: (rgb: Rgb) => boolean): Box | null {
    let found: Box | null = null;

    for (let y = within.y0; y <= within.y1; y++) {
      for (let x = within.x0; x <= within.x1; x++) {
        const at = (y * width + x) * 3;

        if (!match([data[at], data[at + 1], data[at + 2]])) continue;

        found = found
          ? {
              x0: Math.min(found.x0, x),
              y0: Math.min(found.y0, y),
              x1: Math.max(found.x1, x),
              y1: Math.max(found.y1, y),
            }
          : { x0: x, y0: y, x1: x, y1: y };
      }
    }

    return found;
  }

  const red = ([r, g, b]: Rgb): boolean => r > 200 && g < 60 && b < 60;
  const dark = ([r, g, b]: Rgb): boolean => r < 90 && g < 60 && b < 60;
  const white = ([r, g, b]: Rgb): boolean => r > 200 && g > 200 && b > 200;

  async function expectPlaced(view: keyof typeof VIEWS, name: string, extra: Bag = {}): Promise<void> {
    const { frame: size, pane } = VIEWS[view];
    const data = await frame(view, name, extra);
    const band: Box = { x0: 0, y0: pane.y - 80, x1: size.w / 2 - 1, y1: pane.y - 1 };
    const pill = boxOf(data, size.w, band, red);

    expect(pill, 'the pill is drawn above the pane').not.toBeNull();

    const drawn = pill as Box;

    // 36 px high, its bottom 16 px above the pane, its left edge on the pane's (within the encoder's chroma blur).
    expect(Math.abs(drawn.y1 + 1 - (pane.y - 16))).toBeLessThanOrEqual(1);
    expect(Math.abs(drawn.y1 - drawn.y0 + 1 - 36)).toBeLessThanOrEqual(2);
    expect(Math.abs(drawn.x0 - pane.x)).toBeLessThanOrEqual(1);
    expect(drawn.x1 - drawn.x0 + 1).toBeGreaterThanOrEqual(96);

    const inner = { x0: drawn.x0 + 4, y0: drawn.y0 + 4, x1: drawn.x1 - 4, y1: drawn.y1 - 4 };
    const label = boxOf(data, size.w, inner, dark) as Box;
    const chipBand = { x0: drawn.x1 + 1, y0: drawn.y0 - 8, x1: band.x1, y1: drawn.y1 + 8 };
    const chip = boxOf(data, size.w, chipBand, white) as Box;

    expect(label, 'the label is drawn in the pill').not.toBeNull();
    expect(chip, 'the chip is drawn beside the pill').not.toBeNull();
    // The chip starts one 16 px gap after the pill, give or take its first glyph's side bearing.
    expect(chip.x0 - drawn.x1 - 1).toBeGreaterThanOrEqual(14);
    expect(chip.x0 - drawn.x1 - 1).toBeLessThanOrEqual(20);
    // Capitals on one baseline: the bottom of the label's ink and the chip's.
    expect(Math.abs(chip.y1 - label.y1)).toBeLessThanOrEqual(1);
  }

  it('places the pill above the pane and the chip on its baseline, in landscape', async () => {
    await expectPlaced('landscape', 'landscape');
  }, 600_000);

  it('places the pill above the pane and the chip on its baseline, in portrait', async () => {
    await expectPlaced('portrait', 'portrait');
  }, 600_000);

  it('keeps the tint pill in its 36 px above the pane, the chip centred on it', async () => {
    const { frame: size, pane } = VIEWS.landscape;
    const data = await frame('landscape', 'tint', { badgeStyle: 'tint' });
    const band: Box = { x0: 0, y0: pane.y - 80, x1: size.w / 2 - 1, y1: pane.y - 1 };
    // The hairline at 22 %, the dot and the label in the accent: red on the black surface.
    const pill = boxOf(data, size.w, band, ([r, g, b]) => r > 40 && g < 30 && b < 30) as Box;
    const chip = boxOf(data, size.w, { ...band, x0: pill.x1 + 1 }, white) as Box;

    expect(Math.abs(pill.y1 + 1 - (pane.y - 16))).toBeLessThanOrEqual(1);
    expect(Math.abs(pill.y0 - (pane.y - 16 - 36))).toBeLessThanOrEqual(1);
    expect(Math.abs(pill.x0 - pane.x)).toBeLessThanOrEqual(1);
    expect(Math.abs((chip.y0 + chip.y1) / 2 - (pill.y0 + pill.y1) / 2)).toBeLessThanOrEqual(2);
  }, 600_000);

  it('keeps the chip on the label baseline at another chip size', async () => {
    await expectPlaced('landscape', 'chip-size', { chipSize: 14 });
  }, 600_000);
});
