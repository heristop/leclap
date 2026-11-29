import assert from 'node:assert/strict';
import { mkdir, readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Given, Then, When } from '@cucumber/cucumber';
import path from 'node:path';
import { compile, TemplateDescriptorSchema } from 'ffmpeg-video-composer';
import { execFileAsync, framePixels, meanDifference, probeDuration } from '../support/frames.ts';
import type { CompileWorld } from '../support/world.ts';

const fixturePath = fileURLToPath(new URL('../fixtures/color-card.json', import.meta.url));

Given('the color-card template', async function (this: CompileWorld) {
  const raw = await readFile(fixturePath, 'utf8');
  this.descriptor = JSON.parse(raw);

  const result = TemplateDescriptorSchema.safeParse(this.descriptor);
  assert.equal(result.success, true, 'fixture must satisfy TemplateDescriptorSchema');
});

Given('a template missing required fields', function (this: CompileWorld) {
  this.invalidDescriptor = { sections: 'nope' };
});

When('I compile it to a temp build dir', async function (this: CompileWorld) {
  this.outputPath = await compile(
    { buildDir: this.buildDir, assetsDir: this.buildDir, currentLocale: 'en' },
    this.asDescriptor()
  );
});

When('I compile the invalid template', async function (this: CompileWorld) {
  this.outputPath = await compile({ buildDir: this.buildDir }, this.invalidDescriptor as never);
});

Then('an mp4 file is produced', async function (this: CompileWorld) {
  assert.ok(this.outputPath, 'compile should return an output path');

  const { size } = await stat(this.outputPath);
  assert.ok(size > 0, 'output mp4 must be larger than 0 bytes');
});

Then('its probed duration is greater than 0', async function (this: CompileWorld) {
  assert.ok(this.outputPath, 'compile should return an output path');

  const duration = await probeDuration(this.outputPath);
  assert.ok(duration > 0, `expected duration > 0, got ${duration}`);
});

Then('compilation fails without throwing', function (this: CompileWorld) {
  assert.equal(this.outputPath, null, 'invalid template must compile to null');
});

const comparisonFixture = fileURLToPath(new URL('../fixtures/comparison.json', import.meta.url));

// Pane 0 of the comparison layout on a 1280x720 frame with two landscape captures: x 32, y 152, 592x444.
const PANE_ZERO = 'crop=592:444:32:152';
// The band above the panes, where the fixture's kinetic text sits.
const TEXT_BAND = 'crop=1280:120:0:20';
const HOLD = { at: 1, for: 2 };
const TIMELINE_TOTAL = 5;

// A numbered test card, so every frame of a capture differs from the next.
async function stageCapture(dir: string, name: string, seconds: number, extension = 'mp4'): Promise<string> {
  const file = path.join(dir, `${name}.${extension}`);

  await mkdir(dir, { recursive: true });

  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=1280x800:rate=30:duration=${seconds}`,
    '-pix_fmt',
    'yuv420p',
    '-f',
    'mp4',
    file,
  ]);

  return file;
}

async function stageComparison(world: CompileWorld, beforeSeconds: number, folder = ''): Promise<void> {
  const dir = path.join(world.buildDir, folder);
  const extension = folder ? 'webm' : 'mp4';

  world.descriptor = JSON.parse(await readFile(comparisonFixture, 'utf8'));
  world.captures = {
    'before-desktop': await stageCapture(dir, 'before', beforeSeconds, extension),
    'after-desktop': await stageCapture(dir, 'after', 4, extension),
  };
}

Given('the comparison template with two --video captures', async function (this: CompileWorld) {
  await stageComparison(this, 4);
});

// Whitespace, a comma and brackets: each one a way for a path to be read as something else.
Given('the comparison template with captures under a path full of punctuation', async function (this: CompileWorld) {
  await stageComparison(this, 4, 'a b,c/[x]');
});

Given('the comparison template with a 2 second {string} capture', async function (this: CompileWorld, _pane: string) {
  await stageComparison(this, 2);
});

When('I compile it with the captures bound', async function (this: CompileWorld) {
  this.outputPath = await compile(
    { buildDir: this.buildDir, assetsDir: this.buildDir, currentLocale: 'en', userVideoPaths: this.captures },
    this.asDescriptor()
  );
});

Then('its probed duration matches the comparison timeline', async function (this: CompileWorld) {
  assert.ok(this.outputPath, 'compile should return an output path');

  const duration = await probeDuration(this.outputPath);
  assert.ok(Math.abs(duration - TIMELINE_TOTAL) <= 0.05, `expected ${TIMELINE_TOTAL}s ± 0.05, got ${duration}`);
});

Then('the first pane holds still while the section text keeps moving', async function (this: CompileWorld) {
  const output = this.outputPath;
  assert.ok(output, 'compile should return an output path');

  const early = HOLD.at + 0.1;
  const middle = HOLD.at + HOLD.for / 2;
  const [paneA, paneB] = await Promise.all([early, middle].map((at) => framePixels(output, at, PANE_ZERO)));
  const [textA, textB] = await Promise.all([early, middle].map((at) => framePixels(output, at, TEXT_BAND)));
  // Control: the live capture at the end of the pass moves far more than the held one does.
  const live = await framePixels(output, 0.1, PANE_ZERO);
  const moving = await framePixels(output, 0.5, PANE_ZERO);

  assert.ok(meanDifference(paneA, paneB) < 0.3, 'pane 0 must show the same frame through the hold');
  assert.ok(meanDifference(live, moving) > 1, 'the control capture must move');
  assert.ok(meanDifference(textA, textB) > 0.2, 'the section text must still move during the hold');
});
