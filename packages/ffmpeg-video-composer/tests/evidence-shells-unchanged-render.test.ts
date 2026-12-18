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

// The knobs of the evidence block are opt-in: with none of them set, the packaged `evidence`, `evidence-dark` and
// `evidence-house` shells render the very frames they rendered before the knobs existed (house: before the lineage
// knobs of P3b). The baseline is each shell expanded from
// the kit as it was then (tests/fixtures/evidence-baseline/, written with WRITE_EVIDENCE_BASELINE=1 and
// EVIDENCE_BASELINE_KIT=<that kit's src>; only a missing baseline is written); both sides render with today's engine, so an engine change that moves
// pixels moves both alike. Three contents: a landscape viewport, a landscape and a portrait viewport, and portrait
// only. The plain shells have no sound (no clap, no music); the house clap is compared packet for packet too.
//
// Task M4: the shells whose intro card fades or cascades in set `global.cover` (frame 0 is the drawn card). The nine
// baselines were regenerated with that same cover, so only frame 0 differs from the pre-cover renders; every frame
// and the audio of today's render must still equal the baseline's, digest for digest.
//
// The callout pills, the house label-row badge and the kinetic summary and subtitle boxes were rebaselined when they
// were given room for the copy the content allows (html_text_overflow): one-line copy sits where it sat, but its layer
// is taller, so the edge of a pill is resampled from another image and the digests moved.
//
// The pane pill and chip of the default placement became an html layer (before_pill, after_pill): the baselines that
// draw them lost their panes' label and chip and gained those two layers, as the kit expands them, and nothing else.
//
// The shells draw the tint pill by default since 3.8.0: the contents set labels.badgeStyle solid, the look the
// baselines drew, so the solid pills, row badges and legends still render frame for frame as they did.

const execFileAsync = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const kit = path.resolve(here, '../../leclap-creative-kit/src');
const library = path.join(kit, 'library');
const sourceKit = process.env.EVIDENCE_BASELINE_KIT ?? kit;
const baselineDir = path.join(here, 'fixtures/evidence-baseline');

type Bag = Record<string, any>;
type Shell = 'evidence' | 'evidence-dark' | 'evidence-house';

const SHELLS: Shell[] = ['evidence', 'evidence-dark', 'evidence-house'];

const CONTENT: Bag = {
  ticket: 'SHOP-123',
  summary: 'Add to cart becomes a primary button that opens the cart',
  intro: { headline: 'MAKE ADD TO CART OBVIOUS' },
  outro: { headline: 'REVIEW THE CART DRAWER', subtitle: 'Button contrast first, then focus in the drawer' },
  fps: 5,
  labels: { badgeStyle: 'solid' },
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
        {
          capture: 'before',
          highlight: { x: 40, y: 40, w: 200, h: 100 },
          callout: 'Only the count moves',
          pane: { title: 'A link nobody sees', desc: 'Add to cart is small grey text under the product copy.' },
        },
        {
          capture: 'after',
          highlight: { x: 300, y: 200, w: 220, h: 160 },
          callout: 'The cart opens',
          pane: { title: 'One obvious button', desc: 'A primary button where the eye already is.' },
        },
      ],
    },
  ],
};
const PROJECT: Bag = { name: 'Shop', brand: { icon: 'pictures/logo.png' } };

const MOBILE: Bag = {
  name: 'mobile',
  orientation: 'portrait',
  width: 392,
  height: 850,
  clipSeconds: 1.2,
  freeze: { at: 0.6 },
  sides: [
    {
      capture: 'mobileBefore',
      highlight: { x: 20, y: 300, w: 200, h: 80 },
      callout: 'Hidden',
      pane: { title: 'Below the fold', desc: 'The button sits under the description.' },
    },
    {
      capture: 'mobileAfter',
      highlight: { x: 20, y: 120, w: 300, h: 90 },
      callout: 'In view',
      pane: { title: 'Above the fold', desc: 'The button is the first thing.' },
    },
  ],
};

const CONTENTS: Record<string, Bag> = {
  desktop: CONTENT,
  mixed: { ...CONTENT, viewports: [...CONTENT.viewports, MOBILE] },
  portrait: { ...CONTENT, viewports: [MOBILE] },
};
type ContentName = keyof typeof CONTENTS;
const CASES = SHELLS.flatMap((shell) =>
  (Object.keys(CONTENTS) as ContentName[]).map((content) => [shell, content] as const)
);

function kitPartials(from: string): Bag[] {
  return ['evidence-cards', 'evidence-comparison', 'logo-bumper'].map((id) => ({
    id,
    ...(JSON.parse(fs.readFileSync(path.join(from, 'partials', `${id}.json`), 'utf8')) as Bag),
  }));
}

// The shell expanded with the content: what is left once the fields, the scopes and the partials are applied.
function expandedShell(shell: Shell, content: ContentName, from = kit): Bag {
  const descriptor = JSON.parse(fs.readFileSync(path.join(from, 'templates/evidence', `${shell}.json`), 'utf8'));
  const result = expandSectionsSafe({ ...descriptor, partials: kitPartials(from) }, CONTENTS[content], {
    project: PROJECT,
  });

  if (!result.ok) throw new Error(`${result.error.code} at ${result.error.path}: ${result.error.message}`);

  const { partials: _partials, global, ...rest } = result.data as Bag;
  const { fields: _fields, scopes: _scopes, ...kept } = global as Bag;

  return { ...rest, global: kept };
}

const baselineFile = (shell: Shell, content: ContentName) =>
  path.join(baselineDir, content === 'desktop' ? `${shell}.expanded.json` : `${shell}.${content}.expanded.json`);

if (process.env.WRITE_EVIDENCE_BASELINE === '1') {
  fs.mkdirSync(baselineDir, { recursive: true });

  for (const [shell, content] of CASES.filter(([shell, content]) => !fs.existsSync(baselineFile(shell, content)))) {
    const expanded = expandedShell(shell, content, sourceKit);

    fs.writeFileSync(baselineFile(shell, content), `${JSON.stringify(expanded, null, 2)}\n`);
  }
}

describe('evidence shells: the knobs leave the default look as it was', () => {
  const buildDir = testBuildDir('evidence-shells-unchanged');

  async function capture(source: string, file: string, size = '640x480'): Promise<void> {
    const args = ['-v', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=${size}:rate=30`, '-t', '2'];

    await execFileAsync('ffmpeg', [...args, '-pix_fmt', 'yuv420p', file]);
  }

  beforeAll(() => fs.promises.mkdir(buildDir, { recursive: true }));

  afterAll(() => fs.promises.rm(buildDir, { recursive: true, force: true }));

  // Each render in its own build directory, with its own captures: nothing of one render is read by the other.
  async function frameDigests(descriptor: Bag, name: string): Promise<string[]> {
    const dir = path.join(buildDir, name);
    const captures = {
      before: path.join(dir, 'before.mp4'),
      after: path.join(dir, 'after.mp4'),
      mobileBefore: path.join(dir, 'mobile-before.mp4'),
      mobileAfter: path.join(dir, 'mobile-after.mp4'),
    };
    const config = { buildDir: dir, assetsDir: library, currentLocale: 'en', userVideoPaths: captures };

    await fs.promises.mkdir(dir, { recursive: true });
    await Promise.all([
      capture('testsrc2', captures.before),
      capture('smptebars', captures.after),
      capture('testsrc2', captures.mobileBefore, '392x850'),
      capture('rgbtestsrc', captures.mobileAfter, '392x850'),
    ]);

    const output = await compile(config as unknown as ProjectConfig, descriptor as unknown as TemplateDescriptor);

    expect(output, `${name} should render`).not.toBeNull();

    const { stdout } = await execFileAsync('ffmpeg', ['-v', 'error', '-i', output as string, '-f', 'framemd5', '-']);

    return stdout
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => line.split(',').at(-1)?.trim() ?? '');
  }

  it.each(CASES)(
    '%s with the %s content renders frame for frame what it rendered before the knobs',
    async (shell, content) => {
      const baseline = JSON.parse(fs.readFileSync(baselineFile(shell, content), 'utf8')) as Bag;
      const now = expandedShell(shell, content);
      const name = `${shell}-${content}`;
      const [before, after] = [await frameDigests(baseline, `${name}-baseline`), await frameDigests(now, name)];

      expect(before.length).toBeGreaterThan(10);
      expect(after).toEqual(before);
    },
    600_000
  );
});
