import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  clipSilenceThreshold,
  compile,
  FFmpegNodeAdapter,
  pinFillers,
  planTakeTrim,
  type PlanTakeTrimOptions,
  type ProjectConfig,
  type TakeTrim,
  type TemplateDescriptor,
  type TrimSilence,
  type WhisperModelName,
} from 'ffmpeg-video-composer';
import { DETECT_LANGUAGE } from './args.js';
import { displaySize } from './capture-probe.js';
import { setEngineLogLevel } from './log.js';
import { buildProjectConfig } from './render-args.js';
import { compileFailure } from './render-errors.js';
import { assertOutputIsNotInput, finalizeOutput } from './render-manifest.js';
import { heading, hint, step, success } from './ui.js';

// `leclap transcribe <video> --autotrim`: the take without its silences and, with `--fillers [lang]`, without its
// spoken hesitations. It drives the engine rather than a hand-built ffmpeg command: a one-section footage template
// with `trimSilence`, its hesitation cuts pinned (the Whisper pass runs once), compiled at the clip's own size and
// frame rate, so the file is what a template render of the same clip produces.

type Infos = Awaited<ReturnType<FFmpegNodeAdapter['getInfos']>>;

export interface AutotrimFlags {
  input: string;
  autotrim?: boolean;
  /** A language, or `auto` to detect it. */
  fillers?: string;
  /** The spoken language, when it is named apart. */
  language?: string;
  keepPauses?: boolean;
  hardCuts?: boolean;
  srt?: boolean;
  json?: boolean;
}

/** What `--autotrim` cuts: the silences, the hesitations, or both. */
export interface AutotrimCuts {
  hesitations: boolean;
  /** The language of the hesitations; detected from the speech when left out. */
  language?: string;
  /** Leave every silence alone, leading and trailing ones included. */
  keepPauses: boolean;
  /** Leave every join a hard cut of the picture; a join that would jump is blended otherwise. */
  hardCuts?: boolean;
}

function spokenCuts({ fillers, language: spoken }: AutotrimFlags): Pick<AutotrimCuts, 'hesitations' | 'language'> {
  if (fillers === undefined) return { hesitations: false };

  const language = fillers === DETECT_LANGUAGE ? spoken : fillers;

  return { hesitations: true, ...(language !== undefined && { language }) };
}

/** The cuts asked for when `--autotrim` is on, undefined when it is off. Throws on flags that do not go together. */
export function parseAutotrim(flags: AutotrimFlags): AutotrimCuts | undefined {
  if (!flags.autotrim) {
    if (flags.keepPauses) throw new Error('--keep-pauses goes with --autotrim: nothing is cut without it');

    if (flags.hardCuts) throw new Error('--hard-cuts goes with --autotrim: nothing is cut without it');

    return undefined;
  }

  if (flags.input.toLowerCase().endsWith('.json')) {
    throw new Error('--autotrim trims a video, not a template: set options.trimSilence in the template instead');
  }

  if (flags.keepPauses && flags.fillers === undefined) {
    throw new Error('--keep-pauses leaves nothing to cut: add --fillers to cut the hesitations');
  }

  if (flags.srt) throw new Error('--autotrim writes a video; --srt prints captions: use one or the other');

  if (flags.json) throw new Error('--autotrim writes a video; --json prints a report: use one or the other');

  return {
    ...spokenCuts(flags),
    keepPauses: Boolean(flags.keepPauses),
    ...(flags.hardCuts && { hardCuts: true }),
  };
}

/** `<dir>/<name>.trimmed.mp4` next to the input (the engine writes MP4 whatever the input is), or `--out` as given. */
export function autotrimOutput(input: string, out?: string): string {
  if (out !== undefined) return out;

  const { dir, name } = path.parse(input);

  return path.join(dir, `${name}.trimmed.mp4`);
}

/**
 * The `trimSilence` option of a run: edges and long pauses under `threshold`, hesitations, or both. `threshold` is null
 * when the clip's pauses cannot be told from its speech (no silence is cut then). Undefined when nothing is left to cut.
 */
export function autotrimOption(
  { hesitations, language, keepPauses, hardCuts, model }: AutotrimCuts & { model?: WhisperModelName },
  threshold: number | null
): TrimSilence | undefined {
  const silences = !keepPauses && threshold !== null;

  if (!silences && !hesitations) return undefined;

  return {
    edges: silences,
    ...(silences && { gaps: { threshold } }),
    crossfade: true,
    ...(!hardCuts && { dissolve: true }),
    ...(hesitations && { fillers: { ...(language && { language }), ...(model && { model }) } }),
  };
}

/** The clip's own frame: the size it displays at (even, as H.264 needs) and its frame rate. */
export function autotrimFrame(infos: Infos): { scale: string; fps?: number } | null {
  const size = displaySize(infos);

  if (!size) return null;

  const [width, height] = [size.width, size.height].map((side) => Math.max(2, Math.floor(side / 2) * 2));

  return { scale: `${width}:${height}`, ...(infos.frameRate && { fps: infos.frameRate }) };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function cutLines(cuts: ReadonlyArray<[number, number]>): string[] {
  return cuts.map(([from, to]) => `  ${from.toFixed(2)} → ${to.toFixed(2)} s`);
}

/** What heard the hesitations, and in which language when it was detected. */
function languageLine(record: TakeTrim['record']): string[] {
  if (!record) return [];

  const heard = step(`hesitations heard by Whisper${record.model ? ` ${record.model}` : ''}`);

  if (record.languageConfidence === undefined) return [heard];

  return [heard, step(`language detected: ${record.language} (confidence ${record.languageConfidence.toFixed(2)})`)];
}

/** How many joins blend the picture, and over how many frames. */
function blendedLine(dissolve: TakeTrim['dissolve']): string[] {
  const soft = (dissolve ?? []).filter((frames) => frames > 0);

  if (!dissolve || soft.length === 0) return [];

  return [step(`picture blended over ${soft[0]} frames at ${soft.length} of ${plural(dissolve.length, 'join')}`)];
}

/** The summary lines: silences and hesitations apart (count, seconds, each cut), then the total removed. */
export function formatAutotrim(
  trim: Pick<TakeTrim, 'silences' | 'fillers' | 'removed' | 'record' | 'dissolve'>,
  asked: AutotrimCuts,
  output: string
): string[] {
  const heard = languageLine(trim.record);

  if (trim.removed === 0) {
    return [...heard, step('nothing to cut: the video keeps its full length'), step(`wrote ${output}`)];
  }

  const hesitations = trim.fillers.reduce((sum, [from, to]) => sum + (to - from), 0);
  // A hesitation inside a pause goes with it: its seconds count once, as the hesitation.
  const silences = Math.max(0, trim.removed - hesitations);

  return [
    ...heard,
    ...(asked.keepPauses
      ? []
      : [
          success(`${plural(trim.silences.length, 'silence')} cut, ${silences.toFixed(2)} s`),
          ...cutLines(trim.silences),
        ]),
    ...(asked.hesitations
      ? [
          success(`${plural(trim.fillers.length, 'hesitation')} cut, ${hesitations.toFixed(2)} s`),
          ...cutLines(trim.fillers),
        ]
      : []),
    success(`${trim.removed.toFixed(2)} s removed in all`),
    ...blendedLine(trim.dissolve),
    step(`wrote ${output}`),
    hint('Times are in the original clip’s seconds.'),
  ];
}

export interface AutotrimRun extends AutotrimCuts {
  input: string;
  model?: WhisperModelName;
  out?: string;
  /** The transcriber that hears the hesitations (default whisper.cpp). */
  service?: PlanTakeTrimOptions['service'];
}

export interface AutotrimResult {
  lines: string[];
  trim: TakeTrim;
  output: string;
}

async function renderTrimmed(template: TemplateDescriptor, config: ProjectConfig): Promise<string> {
  const reported: { error?: Error } = {};
  const result = await compile(config, template, {
    onError: (error) => {
      reported.error = error;
    },
  });

  if (!result) throw compileFailure(reported.error);

  return result;
}

const NO_THRESHOLD = 'no silence cut: the speech is too close to the room tone to tell the pauses apart';

interface TrimPlan {
  option: TrimSilence | undefined;
  trim: TakeTrim;
}

// What to cut from the staged clip. The threshold is written in the option, so the render makes the reported cuts.
async function planRun(run: AutotrimRun, clip: string, infos: Infos, fps?: number): Promise<TrimPlan> {
  const threshold = run.keepPauses ? null : await clipSilenceThreshold(clip);
  const option = autotrimOption(run, threshold);
  const trim = await planTakeTrim(clip, option ?? { edges: false }, {
    infos,
    ...(fps && { fps }),
    ...(run.service && { service: run.service }),
  });

  if (threshold === null && !run.keepPauses) trim.warnings.push(NO_THRESHOLD);

  return { option, trim };
}

/** Plans the cuts, renders the trimmed clip and returns the lines to print with the cuts and the file. */
export async function autotrimVideo(run: AutotrimRun): Promise<AutotrimResult> {
  const input = path.resolve(run.input);
  const output = path.resolve(autotrimOutput(input, run.out));

  assertOutputIsNotInput(output, [input]);

  const infos = await new FFmpegNodeAdapter().getInfos(input);
  const frame = autotrimFrame(infos);

  if (!frame) throw new Error(`${run.input} has no picture: --autotrim trims a video`);

  if (infos.audioCodec === null) {
    throw new Error(`${run.input} has no audio track: there is no silence or hesitation to find`);
  }

  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'leclap-autotrim-'));

  try {
    // The engine refuses a source path with spaces, and stages clips in the assets dir: both stay in the work dir.
    const clip = path.join(work, `source${path.extname(input).replace(/[^\w.]/g, '')}`);

    await fs.copyFile(input, clip, constants.COPYFILE_FICLONE);

    const { option, trim } = await planRun(run, clip, infos, frame.fps);
    const template: TemplateDescriptor = {
      meta: { name: 'autotrim' },
      global: { musicEnabled: false },
      sections: [
        {
          type: 'project_video',
          name: 'take',
          // A WebM or MKV recording has no stream length for the engine to read: give it the tag's.
          options: {
            ...(option && { trimSilence: option }),
            ...(infos.duration === null && { duration: trim.duration }),
          },
        },
      ],
    };

    setEngineLogLevel('silent');

    const rendered = await renderTrimmed(trim.record ? pinFillers(template, { take: trim.record }) : template, {
      ...buildProjectConfig(work, { build: work, assets: work, deterministic: true }),
      userVideoPaths: { take: clip },
      videoConfig: frame,
    });

    await finalizeOutput(rendered, output);

    return {
      lines: [heading(run.input), ...formatAutotrim(trim, run, output), ...trim.warnings.map((line) => step(line))],
      trim,
      output,
    };
  } finally {
    await fs.rm(work, { recursive: true, force: true });
  }
}
