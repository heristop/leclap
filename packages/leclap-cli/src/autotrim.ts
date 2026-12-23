import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { runCommand } from 'citty';
import { transcribeTemplate, type FillerRecord, type WhisperModelName } from 'ffmpeg-video-composer';
import { heading, hint, step, success } from './ui.js';
import { render } from './commands/render.js';

// `leclap transcribe <video> --fillers <lang> --autotrim`: the take with its spoken hesitations cut out.
// It drives the engine rather than a hand-built ffmpeg command: a one-section footage template with
// `trimSilence.fillers` is pinned (the Whisper pass runs once) and rendered by `leclap render`, so the file
// is what a template render of the same clip produces, join crossfade included.

const execFileAsync = promisify(execFile);

export interface AutotrimFlags {
  input: string;
  autotrim?: boolean;
  fillers?: string;
  srt?: boolean;
  json?: boolean;
}

/** The hesitation language when `--autotrim` is on (null-safe: undefined when it is off). Throws on a bad mix. */
export function parseAutotrim(flags: AutotrimFlags): string | undefined {
  if (!flags.autotrim) return undefined;

  if (flags.fillers === undefined) {
    throw new Error('--autotrim needs --fillers <language> (en, fr, es, de, it): the language is required');
  }

  if (flags.input.toLowerCase().endsWith('.json')) {
    throw new Error('--autotrim trims a video, not a template: set trimSilence.fillers in the template instead');
  }

  if (flags.srt) throw new Error('--autotrim writes a video; --srt prints captions: use one or the other');

  if (flags.json) throw new Error('--autotrim writes a video; --json prints a report: use one or the other');

  return flags.fillers;
}

/** `<dir>/<name>.trimmed<ext>` next to the input, or `--out` as given. */
export function autotrimOutput(input: string, out?: string): string {
  if (out !== undefined) return out;

  const { dir, name, ext } = path.parse(input);

  return path.join(dir, `${name}.trimmed${ext}`);
}

export interface AutotrimTemplateInput {
  language: string;
  model?: WhisperModelName;
  orientation: 'landscape' | 'portrait';
}

/** The in-memory template: the clip as one footage section, only its hesitations cut. */
export function autotrimTemplate({ language, model, orientation }: AutotrimTemplateInput) {
  return {
    meta: { name: 'autotrim' },
    global: { musicEnabled: false, orientation },
    sections: [
      {
        type: 'project_video',
        name: 'take',
        options: {
          trimSilence: { edges: false, fillers: { language, ...(model && { model }) } },
        },
      },
    ],
  };
}

/** The summary lines: count, seconds removed, then each cut in the clip's own seconds. */
export function formatAutotrim({ cuts, output }: { cuts: ReadonlyArray<[number, number]>; output: string }): string[] {
  if (cuts.length === 0) return [step('no filler cut: the take is left as it is'), step(`wrote ${output}`)];

  const seconds = cuts.reduce((sum, [from, to]) => sum + (to - from), 0);
  const lines = cuts.map(([from, to]) => `  ${from.toFixed(2)} → ${to.toFixed(2)} s`);

  return [
    success(`${cuts.length} filler${cuts.length === 1 ? '' : 's'} cut, ${seconds.toFixed(2)} s removed`),
    ...lines,
    step(`wrote ${output}`),
    hint('Times are in the original clip’s seconds.'),
  ];
}

async function orientationOf(file: string): Promise<'landscape' | 'portrait'> {
  const { stdout } = await execFileAsync('ffprobe', [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0',
    file,
  ]);
  const [width, height] = stdout.trim().split(',').map(Number);

  return height > width ? 'portrait' : 'landscape';
}

export interface AutotrimRun {
  input: string;
  language: string;
  model?: WhisperModelName;
  out?: string;
  force?: boolean;
}

export interface AutotrimResult {
  lines: string[];
  cuts: Array<[number, number]>;
  output: string;
}

/** Pins the cuts, renders the trimmed clip and returns the lines to print with the cuts and the file. */
export async function autotrimVideo(run: AutotrimRun): Promise<AutotrimResult> {
  const input = path.resolve(run.input);
  const output = path.resolve(autotrimOutput(input, run.out));
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-autotrim-'));

  try {
    const template = autotrimTemplate({
      language: run.language,
      ...(run.model && { model: run.model }),
      orientation: await orientationOf(input),
    });
    const pinned = await transcribeTemplate(template, {
      assetsDir: path.dirname(input),
      userVideoPaths: { take: input },
      ...(run.model && { model: run.model }),
      force: Boolean(run.force),
      now: () => new Date().toISOString(),
    });
    const file = path.join(work, 'autotrim.json');

    await fs.writeFile(file, JSON.stringify(pinned.descriptor));
    await runCommand(render, {
      rawArgs: [file, '--video', `take=${input}`, '--assets', path.dirname(input), '--build', work, '-o', output, '-q'],
    });
    await fs.access(output);

    const record: FillerRecord | undefined = Object.values(pinned.fillers).at(0);
    const warnings = pinned.fillerWarnings.map((warning) => step(warning));

    const cuts = record?.cuts ?? [];

    return { lines: [heading(run.input), ...formatAutotrim({ cuts, output }), ...warnings], cuts, output };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}
