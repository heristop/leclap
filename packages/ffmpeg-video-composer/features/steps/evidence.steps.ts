import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Given, Then, When } from '@cucumber/cucumber';
import { execFileAsync, framePixels, meanDifference, probeDuration } from '../support/frames.ts';
import type { CompileWorld } from '../support/world.ts';

const FIXTURE = fileURLToPath(new URL('../fixtures/evidence', import.meta.url));
// The built CLI: `pnpm test:integration` builds it before the scenarios run.
const CLI = fileURLToPath(new URL('../../../leclap-cli/dist/index.js', import.meta.url));
// A full evidence render: two comparisons, two HTML cards, the poster and the manifest.
const RENDER_TIMEOUT = 900_000;

// The size of a capture per viewport of the fixture: a desktop page and a phone page.
const CAPTURES = { desktop: '1280x800', mobile: '392x850' };
// A region well inside the capture of each pane, in the 1280x720 frame, clear of the letterbox.
const PANES: Record<string, [string, string]> = {
  // Landscape panes are 592x444 at x 32 and 656, y 152; a 1280x800 capture sits 592x370 in each.
  desktop: ['crop=400:250:128:249', 'crop=400:250:752:249'],
  // Portrait panes (portraitCaptures) hold a 392x850 capture as 286x624 at x 336 and 656, y 76.
  mobile: ['crop=200:400:380:200', 'crop=200:400:700:200'],
};

// A numbered test card that moves, so every frame of a capture differs from the next.
async function stageCapture(file: string, size: string): Promise<void> {
  await execFileAsync('ffmpeg', [
    '-y',
    '-v',
    'error',
    '-f',
    'lavfi',
    '-i',
    `testsrc2=size=${size}:rate=30:duration=7`,
    '-pix_fmt',
    'yuv420p',
    file,
  ]);
}

function exitCode(error: { code?: unknown } | null): number {
  if (error === null) return 0;

  return typeof error.code === 'number' ? error.code : 1;
}

// The exit code and the whole output of the built CLI run in `cwd`; it resolves on a failure too. The CLI is
// plain JavaScript: the runner's `--import tsx/esm` is not passed on (it would not resolve from `cwd`). The
// project sits in the OS temp dir, which the engine always reads from: the CLI gets its own temp dir inside
// the project, so the captures in `raw/` are readable only because the CLI binds them by exact path.
async function runCli(args: string[], cwd: string): Promise<{ code: number; output: string }> {
  const { NODE_OPTIONS: _runnerOptions, ...inherited } = process.env;
  const tmp = path.join(cwd, 'tmp');
  const env = { ...inherited, TMPDIR: tmp, TMP: tmp, TEMP: tmp };

  await mkdir(tmp, { recursive: true });

  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [CLI, ...args],
      { cwd, env, timeout: RENDER_TIMEOUT, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        resolve({ code: exitCode(error), output: `${stdout}${stderr}` });
      }
    );
  });
}

Given('an evidence project with a landscape and a portrait viewport', async function (this: CompileWorld) {
  await cp(FIXTURE, this.buildDir, { recursive: true });
  await mkdir(path.join(this.buildDir, 'raw'), { recursive: true });

  await Promise.all(
    Object.entries(CAPTURES).map(([name, size]) => stageCapture(path.join(this.buildDir, 'raw', `${name}.mp4`), size))
  );
});

When('I run {string}', { timeout: RENDER_TIMEOUT }, async function (this: CompileWorld, command: string) {
  const [binary, ...args] = command.split(' ');

  assert.equal(binary, 'leclap', 'the scenario runs the leclap CLI');

  this.cli = await runCli(args, this.buildDir);
});

Then('the command succeeds', function (this: CompileWorld) {
  assert.equal(this.cli?.code, 0, this.cli?.output);
});

Then(
  'the files {string}, {string} and {string} exist',
  async function (this: CompileWorld, video: string, poster: string, manifest: string) {
    const sizes = await Promise.all(
      [video, poster, manifest].map(async (file) => (await stat(path.join(this.buildDir, file))).size)
    );

    assert.ok(
      sizes.every((size) => size > 0),
      `expected three non-empty files, got ${sizes.join(', ')} bytes`
    );

    this.outputPath = path.join(this.buildDir, video);
  }
);

Then('the video lasts {float} seconds', async function (this: CompileWorld, seconds: number) {
  assert.ok(this.outputPath, 'the video must exist first');

  const duration = await probeDuration(this.outputPath);

  assert.ok(Math.abs(duration - seconds) <= 0.1, `expected ${seconds}s ± 0.1, got ${duration}`);
});

Then(
  'the {string} comparison holds two different frames still around {float} seconds',
  async function (this: CompileWorld, viewport: string, middle: number) {
    const output = this.outputPath;
    const panes = PANES[viewport];

    assert.ok(output, 'the video must exist first');
    assert.ok(panes, `no pane rectangles for ${viewport}`);

    const at = (time: number) => Promise.all(panes.map((crop) => framePixels(output, time, crop)));
    const [early, centre, late] = await Promise.all([middle - 0.5, middle, middle + 0.5].map(at));
    // Control: before the hold the same pane plays, so the same crop moves. Both samples sit after the
    // crossfade into the comparison (0.5 s) and before the hold (middle - 1.5).
    const [playing, later] = await Promise.all([middle - 2.4, middle - 1.7].map(at));

    for (const pane of [0, 1]) {
      assert.ok(meanDifference(early[pane], late[pane]) < 0.5, `pane ${pane} must hold one frame for a second`);
      assert.ok(meanDifference(playing[pane], later[pane]) > 1, `pane ${pane} must play before the hold`);
    }

    assert.ok(meanDifference(centre[0], centre[1]) > 1, 'the two panes must hold different frames');
  }
);

// `--json` prints the result as one JSON line on stdout, its `qc` report included.
Then('no quality check fails', function (this: CompileWorld) {
  const line = this.cli?.output.split('\n').find((text) => text.startsWith('{'));

  assert.ok(line, `expected a JSON result, got: ${this.cli?.output}`);

  const findings: { check: string; status: string }[] = JSON.parse(line).qc?.findings ?? [];
  const failed = findings.filter((finding) => finding.status === 'fail').map((finding) => finding.check);

  assert.ok(findings.length > 0, 'the render must report its quality checks');
  assert.deepEqual(failed, [], `failing checks: ${failed.join(', ')}`);
});
