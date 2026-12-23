import { defineCommand } from 'citty';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  detectSpokenLanguage,
  FILLER_LANGUAGES,
  fillerLanguage,
  findFillers,
  transcribeMediaFile,
  transcribeTemplate,
  transcriptSrt,
  whisperNeeds,
  type Filler,
  type FillerRecord,
  type Transcript,
  type TranscriptPin,
  type WhisperModelName,
} from 'ffmpeg-video-composer';
import { fail, heading, hint, step, success } from '../ui.js';
import { wordmark } from '../theme.js';
import { collectRepeated, parseKeyValues } from '../render-args.js';
import { DETECT_LANGUAGE } from '../args.js';
import { parseAutotrim } from '../autotrim.js';
import { runAutotrim } from '../autotrim-run.js';
import { inOrder, requireWhisper } from '../whisper-setup.js';

// `leclap transcribe <template|media>`: speech → word-timed captions with whisper.cpp, locally.
// - A template: every `subtitles.transcribe` request is transcribed from its section's clip and pinned
//   into `subtitles.words` (+ meta.resolved.transcripts), written back in place or to --out.
// - A media file: its words, language and SRT are printed (--json / --srt). With --fillers [lang], Whisper is
//   prompted to write the hesitations of that language (else the one detected) down, and the ones found are listed (nothing is cut).
//   With --autotrim the video is written without its silences, its hesitations (--fillers), or both.
// The model is downloaded once, only with --download-model.

const MODELS: readonly WhisperModelName[] = ['tiny', 'base', 'small'];

interface Flags {
  input: string;
  section?: string;
  language?: string;
  model?: string;
  fillers?: string;
  autotrim?: boolean;
  keepPauses?: boolean;
  hardCuts?: boolean;
  json?: boolean;
  srt?: boolean;
  downloadModel?: boolean;
  force?: boolean;
  out?: string;
  assets?: string;
}

interface TemplateTranscribeConfigInput {
  flags: Flags;
  model: WhisperModelName | undefined;
  cwd: string;
  userVideoPaths: Record<string, string>;
}

function templateTranscribeConfig({ flags, model, cwd, userVideoPaths }: TemplateTranscribeConfigInput) {
  return {
    assetsDir: path.resolve(cwd, flags.assets ?? 'assets'),
    ...(Object.keys(userVideoPaths).length > 0 && { userVideoPaths }),
    ...(flags.section && { sections: flags.section.split(',').map((name) => name.trim()) }),
    ...(flags.language && { language: flags.language }),
    ...(model && { model }),
    force: Boolean(flags.force),
    now: () => new Date().toISOString(),
  };
}

function parseModel(value: string | undefined): WhisperModelName | undefined {
  if (value === undefined) return undefined;

  if (!MODELS.includes(value as WhisperModelName)) throw new Error(`--model must be one of ${MODELS.join(', ')}`);

  return value as WhisperModelName;
}

function parseFillers(flags: Flags): string | undefined {
  if (flags.fillers === undefined) return undefined;

  const named = flags.fillers === DETECT_LANGUAGE ? flags.language : flags.fillers;

  if (named !== undefined && fillerLanguage(named) === null) {
    throw new Error(
      `--fillers knows no hesitation in "${named}": use one of ${FILLER_LANGUAGES.join(', ')}, or no language to detect it`
    );
  }

  if (flags.input.toLowerCase().endsWith('.json')) throw new Error('--fillers reads a media file, not a template');

  return named ?? DETECT_LANGUAGE;
}

function mean(words: Transcript['words']): number | undefined {
  const scores = words.flatMap((word) => (word.confidence === undefined ? [] : [word.confidence]));

  return scores.length === 0 ? undefined : Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(3));
}

/** One line per pinned section. Pure. */
export function formatPins(pins: readonly TranscriptPin[]): string[] {
  return pins.map(({ section, words, record }) => {
    const how = [[record.engine, record.model].filter(Boolean).join(' '), record.language].filter(Boolean).join(', ');
    const confidence = record.confidence === undefined ? '' : `, confidence ${record.confidence}`;

    return success(`${section}: pinned ${words} word${words === 1 ? '' : 's'} (${how}${confidence})`);
  });
}

/** One line per section whose hesitation cuts were found and pinned. Pure. */
export function formatFillerPins(records: Record<string, FillerRecord>): string[] {
  return Object.entries(records).map(([section, record]) => {
    const count = record.cuts.length;
    const seconds = record.cuts.reduce((sum, [from, to]) => sum + (to - from), 0);
    const how = [[record.engine, record.model].filter(Boolean).join(' '), record.language].filter(Boolean).join(', ');
    const left = record.dropped ? `, ${record.dropped} hint${record.dropped === 1 ? '' : 's'} left alone` : '';

    return success(
      `${section}: ${count} filler${count === 1 ? '' : 's'} cut (${seconds.toFixed(1)} s${left}; ${how}), pinned in meta.resolved.fillers`
    );
  });
}

function fillerLine(filler: Filler): string {
  const confidence = filler.confidence === undefined ? '' : `  confidence ${filler.confidence.toFixed(2)}`;

  return `  ${filler.text}  ${filler.start.toFixed(2)} → ${filler.end.toFixed(2)} s${confidence}`;
}

/** The hesitations found, then those under the confidence floor. Pure. */
export function formatFillers(found: { fillers: readonly Filler[]; skipped: readonly Filler[] }): string[] {
  const count = found.fillers.length;
  const lines = [
    count === 0 ? step('no hesitation found') : success(`${count} hesitation${count === 1 ? '' : 's'} found`),
    ...found.fillers.map(fillerLine),
  ];

  if (found.skipped.length > 0) lines.push(step('under the confidence floor:'), ...found.skipped.map(fillerLine));

  return [...lines, hint('Report only: nothing is cut. Times are in the file’s own seconds.')];
}

function summary(transcript: Transcript): string {
  return `${transcript.words.length} words (${transcript.engine} ${transcript.model ?? ''}, ${transcript.language ?? '?'})`;
}

function mediaOptions(flags: Flags, model: WhisperModelName | undefined, hesitations: string | undefined) {
  const language = flags.language ?? hesitations;

  return {
    ...(language && { language }),
    ...(hesitations && { hesitations }),
    ...(model && { model }),
    ...(flags.downloadModel && { download: true }),
  };
}

function printFillers(input: string, transcript: Transcript, found: { fillers: Filler[]; skipped: Filler[] }): void {
  process.stdout.write(wordmark());
  console.log(
    [
      heading(input),
      step(summary(transcript)),
      transcript.words.map((word) => word.text).join(' '),
      ...formatFillers(found),
    ].join('\n')
  );
}

const LANGUAGE_FLOOR = 0.5;

// The language `--fillers` looks for, detected when none is named.
async function hesitationLanguage(
  flags: Flags,
  model: WhisperModelName | undefined,
  named: string | undefined
): Promise<string | undefined> {
  if (named !== DETECT_LANGUAGE) return named;

  const detected = await detectSpokenLanguage(flags.input, { model, download: flags.downloadModel });
  const known = `Name it: --fillers <${FILLER_LANGUAGES.join('|')}>`;

  if (!detected || detected.confidence < LANGUAGE_FLOOR) {
    throw new Error(`the spoken language could not be told, so no hesitation is listed. ${known}`);
  }

  if (fillerLanguage(detected.language) === null) {
    throw new Error(`the speech is in "${detected.language}", whose hesitations are not known. ${known}`);
  }

  // Standard error: --json and --srt keep standard output for themselves.
  console.error(step(`language detected: ${detected.language} (confidence ${detected.confidence.toFixed(2)})`));

  return detected.language;
}

async function transcribeMedia(
  flags: Flags,
  model: WhisperModelName | undefined,
  named: string | undefined
): Promise<void> {
  const listing = named !== undefined;

  await requireWhisper({
    need: { model: model ?? (listing ? 'small' : 'base'), words: listing },
    machine: flags.json === true || flags.srt === true,
  });

  const hesitations = await hesitationLanguage(flags, model, named);
  const transcript = await transcribeMediaFile(flags.input, mediaOptions(flags, model, hesitations));
  const srt = transcriptSrt(transcript.words);
  const found =
    hesitations === undefined
      ? undefined
      : findFillers(transcript.clauses ?? transcript.words, { language: hesitations });

  if (flags.srt) {
    process.stdout.write(srt);

    return;
  }

  if (flags.json) {
    const report = { ...transcript, confidence: mean(transcript.words), srt, ...found };

    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);

    return;
  }

  if (found) {
    printFillers(flags.input, transcript, found);

    return;
  }

  process.stdout.write(wordmark());
  console.log(
    [
      heading(flags.input),
      success(summary(transcript)),
      srt,
      hint(
        'Paste the words into a section as subtitles.words, or run on a template to pin them there (--json for the words).'
      ),
    ].join('\n')
  );
}

async function transcribeTemplateFile(flags: Flags, model: WhisperModelName | undefined, rawArgs: string[]) {
  const cwd = process.cwd();
  const descriptor = JSON.parse(await fs.readFile(flags.input, 'utf8')) as { sections: [] };
  const videos = parseKeyValues(collectRepeated(rawArgs, 'video'), 'video');
  const userVideoPaths = Object.fromEntries(
    Object.entries(videos).map(([name, file]) => [name, path.resolve(cwd, file)])
  );
  const sections = flags.section?.split(',').map((name) => name.trim());

  // Pinning is all this command does: without Whisper it stops, where a render goes on and keeps the hesitations.
  await inOrder(whisperNeeds(descriptor, { force: flags.force, model, sections }), (need) =>
    requireWhisper({ need, machine: flags.json })
  );

  const result = await transcribeTemplate(descriptor, templateTranscribeConfig({ flags, model, cwd, userVideoPaths }));

  if (flags.json) {
    process.stdout.write(`${JSON.stringify(result.descriptor, null, 2)}\n`);

    return;
  }

  const target = flags.out ?? flags.input;
  const pinned = result.pins.length + Object.keys(result.fillers).length;
  const lines = [heading(flags.input), ...formatPins(result.pins), ...formatFillerPins(result.fillers)];

  for (const warning of result.stale) lines.push(fail(`${warning.code}: ${warning.message}`), hint(warning.hint ?? ''));

  for (const warning of result.fillerWarnings) lines.push(fail(warning));

  if (pinned > 0) await fs.writeFile(target, `${JSON.stringify(result.descriptor, null, 2)}\n`);

  lines.push(
    pinned > 0 ? step(`wrote ${target}`) : step('nothing to transcribe (use --force to redo pinned sections)')
  );
  process.stdout.write(wordmark());
  console.log(lines.join('\n'));
}

export const transcribe = defineCommand({
  meta: { name: 'transcribe', description: 'Transcribe speech into word-timed captions with whisper.cpp, locally' },
  args: {
    input: {
      type: 'positional',
      description: 'A template (.json) to pin, or a media file to transcribe',
      required: true,
    },
    section: { type: 'string', description: 'Only these sections (comma-separated)' },
    language: { type: 'string', description: 'Spoken language, e.g. en, fr (default: detected)' },
    model: {
      type: 'string',
      description: 'Whisper model: tiny, base (148 MB, the default) or small (488 MB, the default with --fillers)',
    },
    fillers: {
      type: 'string',
      description: `Media: list the hesitations (euh, um…), in the language spoken or the one given: ${FILLER_LANGUAGES.join(', ')} (nothing is cut, unless --autotrim). Needs Whisper; without it --autotrim cuts the silences only`,
    },
    autotrim: {
      type: 'boolean',
      description:
        'Media: write the video without its leading and trailing silence and long pauses, and with --fillers without the hesitations found, to <name>.trimmed.mp4 or --out. Without --fillers, a second voice much quieter than the main one can count as silence',
      default: false,
    },
    keepPauses: {
      type: 'boolean',
      description: 'With --autotrim --fillers: cut the hesitations only, leave every silence alone',
      default: false,
    },
    hardCuts: {
      type: 'boolean',
      description: 'With --autotrim: never blend the picture at a join (a join that would jump is blended over 0.1 s)',
      default: false,
    },
    json: {
      type: 'boolean',
      description: 'Media: print words + SRT as JSON; template: print the pinned template',
      default: false,
    },
    srt: { type: 'boolean', description: 'Media: print SRT', default: false },
    downloadModel: {
      type: 'boolean',
      description: 'Download the whisper model if missing (once, checksum-verified)',
      default: false,
    },
    force: {
      type: 'boolean',
      description: 'Re-transcribe sections that are already pinned, and look for their hesitations again',
      default: false,
    },
    out: { type: 'string', description: 'Write the pinned template (or, with --autotrim, the trimmed video) here' },
    assets: { type: 'string', description: 'Assets dir for videoUrl clips (default ./assets)' },
    video: { type: 'string', description: 'Bind a clip: --video section=path (repeatable)' },
  },
  async run({ args, rawArgs }) {
    try {
      const flags = args as unknown as Flags;
      const model = parseModel(flags.model);
      const hesitations = parseFillers(flags);
      const cuts = parseAutotrim(flags);
      const stats = await fs.stat(flags.input);

      if (!stats.isFile()) throw new Error(`${flags.input} is not a file`);

      if (flags.downloadModel) process.env.LECLAP_WHISPER_DOWNLOAD = '1';

      if (flags.input.toLowerCase().endsWith('.json')) {
        await transcribeTemplateFile(flags, model, rawArgs);

        return;
      }

      if (cuts) {
        await runAutotrim({
          input: flags.input,
          ...cuts,
          ...(model && { model }),
          ...(flags.out && { out: flags.out }),
        });

        return;
      }

      await transcribeMedia(flags, model, hesitations);
    } catch (error) {
      console.error(fail(error instanceof Error ? error.message : String(error)));
      process.exitCode = 1;
    }
  },
});
