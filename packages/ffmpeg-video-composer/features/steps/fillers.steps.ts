import assert from 'node:assert/strict';
import { access, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Given, Then, When } from '@cucumber/cucumber';
import { detectWhisperBackend, ensureWhisperModel } from 'ffmpeg-video-composer';
import { runCli, RENDER_TIMEOUT } from '../support/cli.ts';
import { execFileAsync, probeDuration } from '../support/frames.ts';
import type { CompileWorld } from '../support/world.ts';

const FRAME = 1 / 30;
// Two hesitations, spelled as the voice reads them: "euh", "uh" and "um".
const LANGUAGES: Record<string, { code: string; speech: string }> = {
  French: {
    code: 'fr',
    speech:
      "Bonjour à tous. Aujourd'hui, euh, je voulais vous présenter le projet. Il avance bien, euh, et nous livrons demain matin.",
  },
  English: {
    code: 'en',
    speech:
      'Hello everyone. Today, uh, I wanted to show you the project. It is going well, um, and we ship tomorrow morning.',
  },
};

async function canRun(command: string, args: string[]): Promise<boolean> {
  return execFileAsync(command, args).then(
    () => true,
    () => false
  );
}

// Whisper (the CLI backend, with word timings) and its base model must be there; nothing is downloaded. A model
// path from LECLAP_WHISPER_MODEL is returned as given, so its file is checked too.
async function whisperReady(): Promise<boolean> {
  const backend = await detectWhisperBackend();

  if (backend?.kind !== 'whisper-cli') return false;

  try {
    await access(await ensureWhisperModel('base', { download: false }));

    return true;
  } catch {
    return false;
  }
}

Given(
  'a {word} take with two spoken hesitations read by {string}',
  async function (this: CompileWorld, language: string, voiceName: string) {
    const voice = await canRun('say', ['-v', voiceName, '-o', path.join(this.buildDir, 'probe.aiff'), 'test']);

    if (!voice || !(await whisperReady())) {
      // Reported as skipped (never as passed): this host has no macOS voice, whisper-cli or base model.
      console.warn(
        `[fillers] scenario skipped: needs the macOS voice "${voiceName}", whisper-cli and the whisper base model`
      );

      return 'skipped';
    }

    const speech = path.join(this.buildDir, 'take.aiff');
    const take = path.join(this.buildDir, 'take.mp4');

    await execFileAsync('say', ['-v', voiceName, '-o', speech, LANGUAGES[language].speech]);
    const args = [
      '-y',
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=black:s=320x180:r=30',
      '-i',
      speech,
      '-shortest',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      take,
    ];

    await execFileAsync('ffmpeg', args);
    this.take.duration = await probeDuration(take);

    return 'ready';
  }
);

Given('a template that cuts the {word} hesitations of the take', async function (this: CompileWorld, language: string) {
  const template = {
    meta: { name: 'fillers' },
    global: { musicEnabled: false },
    sections: [
      {
        type: 'project_video',
        name: 'take',
        options: { trimSilence: { edges: false, fillers: { language: LANGUAGES[language].code, model: 'base' } } },
      },
    ],
  };

  await writeFile(path.join(this.buildDir, 'template.json'), JSON.stringify(template, null, 2));
});

async function pinnedCuts(world: CompileWorld): Promise<Array<[number, number]>> {
  const pinned = JSON.parse(await readFile(path.join(world.buildDir, 'template.json'), 'utf8')) as {
    meta?: { resolved?: { fillers?: { take?: { cuts: Array<[number, number]> } } } };
  };

  return pinned.meta?.resolved?.fillers?.take?.cuts ?? [];
}

Then('the template pins two hesitation cuts', async function (this: CompileWorld) {
  const cuts = await pinnedCuts(this);

  assert.equal(cuts.length, 2, `expected the two spoken "euh" to be cut, got ${JSON.stringify(cuts)}`);
});

Then('the render is shorter than the take by the pinned cuts, within one frame', async function (this: CompileWorld) {
  const cut = (await pinnedCuts(this)).reduce((sum, [from, to]) => sum + (to - from), 0);
  const rendered = await probeDuration(path.join(this.buildDir, 'out', 'take.mp4'));

  this.take.rendered = rendered;
  assert.ok(cut > 0.2, `the pinned cuts must remove something, got ${cut}s`);
  assert.ok(
    Math.abs(this.take.duration - cut - rendered) <= FRAME,
    `expected ${this.take.duration}s - ${cut}s = ${(this.take.duration - cut).toFixed(3)}s within a frame, got ${rendered}s`
  );
});

// A model path that does not exist: a Whisper run would fail the render with whisper_model_missing.
When(
  'I render again with no Whisper model available',
  { timeout: RENDER_TIMEOUT },
  async function (this: CompileWorld) {
    this.cli = await runCli(
      ['render', 'template.json', '--video', 'take=take.mp4', '-o', 'out/again.mp4'],
      this.buildDir,
      {
        LECLAP_WHISPER_MODEL: path.join(this.buildDir, 'no-such-model.bin'),
      }
    );
  }
);

Then('the render has the same length again', async function (this: CompileWorld) {
  const again = await probeDuration(path.join(this.buildDir, 'out', 'again.mp4'));

  assert.ok(Math.abs(again - this.take.rendered) <= 0.001, `expected ${this.take.rendered}s again, got ${again}s`);
});
