import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compile } from '@/index';
import { expandSectionsSafe } from '@/core/expand-sections';
import { videoTimeline } from '@/core/timing/video-timeline';
import { resolveCover } from '@/editor/utils/cover-time';
import { TemplateValidator } from '@/services/TemplateValidator';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import { testBuildDir } from './fixtures/build-dir';
import { compareFrames, frameCount } from './fixtures/pixel-compare';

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

function duration(file: string): number {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]);

  return Number.parseFloat(out.toString());
}

describe('evidence video: frame 0 is a drawn frame', () => {
  const buildDir = testBuildDir('evidence-first-frame');

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  async function renderEvidence(shell: Shell, cards: Bag): Promise<{ video: string; settledFrame: number }> {
    return renderBeat(expanded(shell, cards), `${shell}-${JSON.stringify(cards).replace(/\W+/g, '')}`);
  }

  async function renderBeat(
    descriptor: Bag,
    name: string,
    shared?: string
  ): Promise<{ video: string; settledFrame: number }> {
    const dir = shared ?? path.join(buildDir, name);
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
    const intro = videoTimeline(descriptor).sections.find((section) => section.name === 'evidence_intro');

    expect(video).not.toBeNull();

    // A shared directory (the logo beat's media must sit in the build directory): keep each render's own file.
    const kept = shared ? path.join(dir, `${name}.mp4`) : (video as string);

    if (shared) await fs.promises.copyFile(video as string, kept);

    return { video: kept, settledFrame: Math.round(((intro?.end ?? 0) - 0.6) * FPS) };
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
    ['a moment past the end of the video', 8, 3, 6.97],
    ['a moment past ten seconds', 10.5, 30, 10],
  ])('%s is clamped with an advisory, never refused', (_name, at, firstSection, clamped) => {
    const section = (name: string, duration: number) => ({ type: 'color_background', name, options: { duration } });
    const template = {
      global: { cover: { at }, fps: 30 },
      sections: [section('one', firstSection), section('two', 4)],
    };
    const validator = new TemplateValidator();
    const warning = validator.getMotionWarnings(template).find((found) => found.code === 'cover_time_clamped');

    expect(validator.validateTemplate(template).errors ?? []).toEqual([]);
    expect(warning).toMatchObject({ path: 'global.cover.at', severity: 'warn' });
    expect(warning?.message).toContain(`${at} s`);
    expect(resolveCover(at, template, 30).at).toBeCloseTo(clamped, 1);
  });

  it.each([
    ['without', {}],
    ['with', { logoBeat: { media: 'logo.mp4', duration: 1.5, until: 1 } }],
  ])('a 30 s intro %s a logo beat clamps the cover to 10 s and still validates', (_name, extra) => {
    const descriptor = expanded('evidence', { style: 'flat', introDuration: 30, ...extra });
    const bindings = { before: 'before.mp4', after: 'after.mp4' };
    const validator = new TemplateValidator({ layoutBindings: bindings });
    const clamped = validator.getMotionWarnings(descriptor).filter((found) => found.code === 'cover_time_clamped');

    expect(validator.validateTemplate(descriptor).errors?.map((error) => error.code) ?? []).not.toContain(
      'cover_time_invalid'
    );
    expect(clamped).toHaveLength(1);
    expect(resolveCover(descriptor.global.cover.at, descriptor, FPS)).toMatchObject({ at: 10, clamped: true });
  });

  it.each([
    ['the content', { ...CONTENT, cards: { style: 'flat', introDuration: 12 } }, { name: 'Shop' }],
    ['the project file', CONTENT, { name: 'Shop', evidence: { fps: 10, cards: { style: 'flat', introDuration: 12 } } }],
  ])('a 12 s intro set in %s gives the clamp advisory on the raw shell, once', (_name, values, project) => {
    const descriptor = JSON.parse(fs.readFileSync(path.join(kit, 'templates/evidence/evidence.json'), 'utf8'));
    const partials = ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
      id,
      ...JSON.parse(fs.readFileSync(path.join(kit, 'partials', `${id}.json`), 'utf8')),
    }));
    const warnings = new TemplateValidator().getMotionWarnings({ ...descriptor, partials }, undefined, values, project);
    const clamped = warnings.filter((found) => found.code === 'cover_time_clamped');

    expect(clamped).toHaveLength(1);
    expect(clamped[0].message).toContain('frame at 10 s');
  });

  it('a card intro behind a logo beat validates and renders with its settled card as frame 0', async () => {
    const dir = path.join(buildDir, 'logo-beat-media');
    const logo = path.join(dir, 'logo.mp4');

    await fs.promises.mkdir(dir, { recursive: true });
    execFileSync('ffmpeg', [
      '-v',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:rate=30',
      '-t',
      '2',
      '-pix_fmt',
      'yuv420p',
      logo,
    ]);

    const cards = { style: 'card', logoBeat: { media: logo, duration: 1.5, until: 1 } };
    const covered = expanded('evidence', cards);
    const plain = { ...covered, global: { ...covered.global, cover: undefined } };

    const bindings = { before: 'before.mp4', after: 'after.mp4' };

    expect(new TemplateValidator({ layoutBindings: bindings }).validateTemplate(covered).errors ?? []).toEqual([]);

    const [withCover, without] = [
      await renderBeat(covered, 'beat-covered', dir),
      await renderBeat(plain, 'beat-plain', dir),
    ];

    expect(frameCount(withCover.video)).toBe(frameCount(without.video));
    expect(Math.abs(duration(withCover.video) - duration(without.video))).toBeLessThan(0.01);
    expect(
      compareFrames(withCover.video, withCover.video, { frames: [0], framesB: [withCover.settledFrame], minPsnr: 35 })
        .failing
    ).toEqual([]);
  }, 600_000);
});
