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

// A corner mark is an `image` input of every evidence section. A `.gif` mark goes through the gif demuxer,
// which has no `-loop` option: it is stream-looped, so the render completes and lasts as long as without a mark.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const library = path.join(kit, 'library');

type Bag = Record<string, any>;

const content = (): Bag => ({
  ticket: 'SHOP-1',
  summary: 'A corner mark',
  intro: { headline: 'MARK' },
  outro: { headline: 'DONE', subtitle: 'Done' },
  fps: 5,
  cards: { introDuration: 1, outroDuration: 1 },
  motion: { hold: 0.6 },
  viewports: [
    {
      name: 'desktop',
      width: 640,
      height: 480,
      clipSeconds: 1.2,
      freeze: { at: 0.6 },
      sides: [
        { capture: 'before', callout: 'Before', pane: { title: 'Before', desc: 'Before.' } },
        { capture: 'after', callout: 'After', pane: { title: 'After', desc: 'After.' } },
      ],
    },
  ],
});

function expanded(mark?: string): Bag {
  const descriptor = JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence/evidence.json'), 'utf8'));
  const partials = ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
    id,
    ...JSON.parse(fs.readFileSync(path.join(kit, 'partials', `${id}.json`), 'utf8')),
  }));
  const result = expandSectionsSafe({ ...descriptor, partials }, content(), {
    project: {
      name: 'Shop',
      ...(mark ? { evidence: { cornerMark: { url: mark, position: [8, 8], width: 64, opacity: 1 } } } : {}),
    },
  });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

describe('evidence corner mark as a gif', () => {
  const buildDir = testBuildDir('evidence-corner-mark');

  async function render(name: string, mark?: string): Promise<string[]> {
    const dir = path.join(buildDir, name);
    const captures = { before: path.join(dir, 'before.mp4'), after: path.join(dir, 'after.mp4') };
    const config = { buildDir: dir, assetsDir: library, currentLocale: 'en', userVideoPaths: captures };

    await fs.promises.mkdir(dir, { recursive: true });
    for (const [source, file] of [
      ['testsrc2', captures.before],
      ['smptebars', captures.after],
    ]) {
      await execFileAsync(
        'ffmpeg',
        ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=640x480:rate=30`].concat([
          '-t',
          '2',
          '-pix_fmt',
          'yuv420p',
          file,
        ])
      );
    }

    const output = await compile(
      config as unknown as ProjectConfig,
      expanded(mark ? path.join(dir, mark) : undefined) as unknown as TemplateDescriptor
    );

    expect(output, `${name} should render`).not.toBeNull();

    const { stdout } = await execFileAsync('ffmpeg', ['-v', 'error', '-i', output as string, '-f', 'framemd5', '-']);

    return stdout
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => line.split(',').at(-1)?.trim() ?? '');
  }

  async function writeMark(name: string, file: string): Promise<void> {
    const dir = path.join(buildDir, name);

    await fs.promises.mkdir(dir, { recursive: true });
    await execFileAsync(
      'ffmpeg',
      [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        'color=c=red:s=64x64:r=2',
        '-frames:v',
        file.endsWith('.gif') ? '2' : '1',
        '-update',
        '1',
      ].concat([path.join(dir, file)])
    );
  }

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  it('renders with a 2-frame gif mark that is drawn, as long as without a mark', async () => {
    await writeMark('gif', 'mark.gif');

    const [plain, gif] = [await render('plain'), await render('gif', 'mark.gif')];

    expect(plain.length).toBeGreaterThan(10);
    expect(gif).toHaveLength(plain.length);
    expect(gif.some((digest, at) => digest !== plain[at])).toBe(true);
  }, 600_000);

  it('draws a png mark: some frame differs from the render without it', async () => {
    await writeMark('png', 'mark.png');

    const [plain, png] = [await render('plain-png'), await render('png', 'mark.png')];

    expect(png).toHaveLength(plain.length);
    expect(png.some((digest, at) => digest !== plain[at])).toBe(true);
  }, 600_000);
});
