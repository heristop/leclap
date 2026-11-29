import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { expandSectionsSafe } from '@/core/expand-sections';
import { videoTimeline } from '@/core/timing/video-timeline';
import { TemplateValidator } from '@/services/TemplateValidator';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';
import { compareFrames } from './fixtures/pixel-compare';

// GitHub and GitLab show frame 0 of an attached mp4 until someone presses play, so it must be a drawn frame:
// the cards that fade or cascade in (card, kinetic, flat, document) open on the frame at the end of their
// entrance (`global.cover`). A slate is still, and a video without an intro opens on its comparison.

type Bag = Record<string, any>;
type Shell = 'evidence' | 'evidence-dark' | 'evidence-house';

const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const FPS = 15;
const FAILING_STYLES = ['card', 'kinetic', 'flat', 'document'];
const SHELLS: Shell[] = ['evidence', 'evidence-dark', 'evidence-house'];
const CONTENT: Bag = {
  ticket: 'SHOP-123',
  summary: 'Add to cart becomes a primary button that opens the cart',
  intro: { headline: 'MAKE ADD TO CART OBVIOUS' },
  outro: { headline: 'REVIEW THE CART DRAWER', subtitle: 'Button contrast first' },
  fps: FPS,
  motion: { hold: 0.6 },
  viewports: [
    {
      name: 'desktop',
      width: 1280,
      height: 720,
      clipSeconds: 1.2,
      freeze: { at: 0.6 },
      sides: [
        { capture: 'before', pane: { title: 'A link nobody sees', desc: 'Small grey text.' } },
        { capture: 'after', pane: { title: 'One obvious button', desc: 'A primary button.' } },
      ],
    },
  ],
};

function expanded(shell: Shell, cards: Bag): Bag {
  const descriptor = JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence', `${shell}.json`), 'utf8'));
  const partials = ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
    id,
    ...JSON.parse(fs.readFileSync(path.join(kit, 'partials', `${id}.json`), 'utf8')),
  }));
  const result = expandSectionsSafe({ ...descriptor, partials }, { ...CONTENT, cards }, { project: { name: 'Shop' } });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

describe('evidence video: frame 0 is a drawn frame', () => {
  const buildDir = testBuildDir('evidence-first-frame');

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  async function renderEvidence(shell: Shell, cards: Bag): Promise<{ video: string; settledFrame: number }> {
    const descriptor = expanded(shell, cards);
    const dir = path.join(buildDir, `${shell}-${JSON.stringify(cards).replace(/\W+/g, '')}`);
    const captures = { before: path.join(dir, 'before.mp4'), after: path.join(dir, 'after.mp4') };
    const source = (name: string, file: string) =>
      execFileSync('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'lavfi',
        '-i',
        `${name}=size=1280x720:rate=30`,
        '-t',
        '2',
        '-pix_fmt',
        'yuv420p',
        file,
      ]);

    await fs.promises.mkdir(dir, { recursive: true });
    source('testsrc2', captures.before);
    source('smptebars', captures.after);

    const config = {
      buildDir: dir,
      assetsDir: path.join(kit, 'library'),
      currentLocale: 'en',
      userVideoPaths: captures,
    };
    const video = await compile(config as unknown as ProjectConfig, descriptor as unknown as TemplateDescriptor);
    const intro = videoTimeline(descriptor).sections[0];

    expect(video).not.toBeNull();

    return { video: video as string, settledFrame: Math.round((intro.end - 0.6) * FPS) };
  }

  it.each(FAILING_STYLES.flatMap((style) => SHELLS.map((shell) => [shell, style] as const)))(
    'frame 0 of the %s shell with a %s intro is its settled card',
    async (shell, style) => {
      const { video, settledFrame } = await renderEvidence(shell, { style });

      expect(compareFrames(video, video, { frames: [0], framesB: [settledFrame], minPsnr: 35 }).failing).toEqual([]);
    },
    600_000
  );

  it.each(SHELLS)('the %s shell leaves a slate and a video without intro as they were', (shell) => {
    expect(expanded(shell, { style: 'slate' }).global.cover).toBeUndefined();
    expect(expanded(shell, { intro: false }).global.cover).toBeUndefined();
    expect(expanded(shell, { style: 'card' }).global.cover).toEqual({ at: expect.any(String) });
  });

  it('a validation error names a cover time it cannot place', () => {
    const template = {
      global: { cover: { at: 'nowhere.end' } },
      sections: [
        { type: 'color_background', name: 'a', options: { duration: 2 } },
        { type: 'color_background', name: 'b', options: { duration: 2 } },
      ],
    };
    const result = new TemplateValidator().validateTemplate(template);

    expect(result.errors?.[0]).toMatchObject({ code: 'cover_time_invalid', path: 'global.cover.at' });
  });

  it('a one-section template ignores the cover with an advisory', () => {
    const template = {
      global: { cover: { at: 1 } },
      sections: [{ type: 'color_background', name: 'a', options: { duration: 2 } }],
    };
    const warnings = new TemplateValidator().getMotionWarnings(template);

    expect(warnings.map((warning) => warning.code)).toContain('cover_needs_assembly');
  });

  it.each([
    ['a moment past the first section', 'two.end'],
    ['a moment past ten seconds', 12],
  ])('%s is a cover_time_invalid', (_name, at) => {
    const section = (name: string, duration: number) => ({ type: 'color_background', name, options: { duration } });
    const template = { global: { cover: { at } }, sections: [section('one', 30), section('two', 4)] };
    const result = new TemplateValidator().validateTemplate(
      at === 'two.end' ? { ...template, sections: [section('one', 3), section('two', 4)] } : template
    );

    expect(result.errors?.[0]).toMatchObject({ code: 'cover_time_invalid', path: 'global.cover.at' });
  });
});
