// Node transcription of one media file with whisper.cpp: the first audio stream is extracted to a 16 kHz
// mono WAV with FFmpeg, whisper.cpp runs on it (whisper-detect.ts picks the CLI or FFmpeg's filter), and
// the word times are refined against the voiced spans of the same audio (core/captions/word-timing.ts).
// Local only: the audio never leaves the machine; the model is downloaded once, on an explicit opt-in.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Transcript } from '@/core/captions/transcript';
import type { TranscriptionService } from '../../director/transcribe-sections';
import { anchorWordTimes, refineWordTimes } from '@/core/captions/word-timing';
import { fillerPrompt } from '@/core/footage/fillers';
import { MAX_ANALYSIS_SECONDS, MAX_HESITATION_SECONDS } from '@/core/footage/analysis-limits';
import { SPAN_FRAME_SECONDS, voicedSpans } from '@/core/audio/speech-spans';
import { assertSteady, decodeLevels, decodeMonoPcm, monoInput, tooLong } from '../../platform/ffmpeg/decode-pcm-node';
import { detectWhisperBackend, transcriberUnavailable, type WhisperBackend } from './whisper-detect';
import { FILLER_DEFAULTS } from '@/core/footage/keep-ranges';
import { detectSpokenLanguage } from './detect-language-node';
import { DEFAULT_WHISPER_MODEL, ensureWhisperModel, type WhisperModelName } from './whisper-models';
import { findWhisperGap } from './whisper-gap';
import { runFfmpegWhisper, runProcess, runWhisperCli, type RawTranscript } from './whisper-run';
import { fileDigest as hexDigest } from '../command-inputs-node';

const WHISPER_RATE = 16000;

export interface TranscribeDeps {
  detect: () => Promise<WhisperBackend | null>;
  ensureModel: typeof ensureWhisperModel;
  extractWav: (file: string, wav: string, ffmpeg: string, signal?: AbortSignal) => Promise<void>;
  /** The level of each 20 ms of the WAV. */
  levels: (wav: string) => Promise<number[]>;
  runCli: typeof runWhisperCli;
  runFilter: typeof runFfmpegWhisper;
}

export interface TranscribeMediaOptions {
  language?: string;
  model?: WhisperModelName;
  /** Prompt whisper.cpp to write down this language's hesitations ("euh", "um") instead of dropping them. */
  hesitations?: string;
  /** Download the model when missing (the explicit opt-in). */
  download?: boolean;
  /** FFmpeg binary (default `ffmpeg` on PATH). */
  ffmpeg?: string;
  signal?: AbortSignal;
  onDownloadProgress?: (received: number, total: number) => void;
  deps?: Partial<TranscribeDeps>;
}

/** sha256:<hex> of a file's bytes (the pin's clip digest; cached per path, size and mtime). */
export async function fileDigest(file: string): Promise<string> {
  return `sha256:${await hexDigest(file)}`;
}

/** The sound of `file` as a 16 kHz mono WAV; an error, never a shorter file, past `maxSeconds`. */
export async function extractWav(
  file: string,
  wav: string,
  ffmpeg: string,
  signal?: AbortSignal,
  maxSeconds = MAX_ANALYSIS_SECONDS
): Promise<void> {
  // One second more than allowed: a file that fills it is too long.
  const write = ['-t', String(maxSeconds + 1), '-ac', '1', '-ar', String(WHISPER_RATE), '-c:a', 'pcm_s16le', '-y', wav];
  const { stderr } = await runProcess(ffmpeg, [...monoInput(file, WHISPER_RATE), ...write], { signal });

  assertSteady(stderr);

  if (fs.statSync(wav).size > (maxSeconds + 0.5) * WHISPER_RATE * Int16Array.BYTES_PER_ELEMENT) {
    throw new Error(`could not transcribe ${file}: ${tooLong(maxSeconds)}`);
  }
}

function defaults(options: TranscribeMediaOptions): TranscribeDeps {
  const ffmpeg = options.ffmpeg ?? 'ffmpeg';

  return {
    detect: () => detectWhisperBackend({ ffmpeg }),
    ensureModel: ensureWhisperModel,
    extractWav,
    levels: (wav) =>
      decodeLevels(wav, {
        ffmpeg,
        sampleRate: WHISPER_RATE,
        frameSeconds: SPAN_FRAME_SECONDS,
        signal: options.signal,
      }),
    runCli: runWhisperCli,
    runFilter: runFfmpegWhisper,
    ...options.deps,
  };
}

// The DTW preset of the model in use (a custom LECLAP_WHISPER_MODEL is named by its file, else no DTW).
function dtwPreset(model: string, name: WhisperModelName): string | undefined {
  if (!process.env.LECLAP_WHISPER_MODEL) return name;

  const match = /ggml-(tiny|base|small|medium)(\.en)?\.bin$/.exec(path.basename(model));

  return match ? match.slice(1).join('') : undefined;
}

async function runBackend(
  backend: WhisperBackend,
  deps: TranscribeDeps,
  run: { wav: string; model: string; name: WhisperModelName; options: TranscribeMediaOptions }
): Promise<RawTranscript> {
  const { wav, model, options } = run;

  if (backend.kind === 'ffmpeg-filter') {
    return deps.runFilter({ ffmpeg: backend.ffmpeg, wav, model, language: options.language, signal: options.signal });
  }

  const modelName = dtwPreset(model, run.name);
  const prompt = fillerPrompt(options.hesitations);

  return deps.runCli({
    binary: backend.binary,
    wav,
    model,
    modelName,
    language: options.language,
    ...(prompt === undefined ? {} : { prompt }),
    signal: options.signal,
  });
}

function timed(
  raw: RawTranscript,
  spans: ReadonlyArray<readonly [number, number]>,
  options: TranscribeMediaOptions
): Pick<Transcript, 'words' | 'clauses'> {
  const words = refineWordTimes(raw.words, spans);

  if (options.hesitations === undefined || !raw.clauses) return { words };

  return { words, clauses: anchorWordTimes(raw.clauses, spans) };
}

/** Word-timed transcript of a media file's speech, times in the file's own seconds. */
export async function transcribeMediaFile(file: string, options: TranscribeMediaOptions = {}): Promise<Transcript> {
  const deps = defaults(options);
  const backend = await deps.detect();

  if (!backend) throw transcriberUnavailable();

  const name = options.model ?? (options.hesitations === undefined ? DEFAULT_WHISPER_MODEL : FILLER_DEFAULTS.model);
  const model = await deps.ensureModel(name, {
    download: options.download,
    signal: options.signal,
    onProgress: options.onDownloadProgress,
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-transcribe-'));

  try {
    const wav = path.join(dir, 'audio.wav');
    await deps.extractWav(file, wav, options.ffmpeg ?? 'ffmpeg', options.signal);

    const raw = await runBackend(backend, deps, { wav, model, name, options });
    const spans = voicedSpans(await deps.levels(wav));
    const language = raw.language ?? options.language;
    const coarse = backend.kind === 'ffmpeg-filter';

    return {
      engine: coarse ? 'ffmpeg-whisper' : 'whisper.cpp',
      model: name,
      ...(language === undefined ? {} : { language }),
      ...(coarse ? { coarse } : {}),
      ...timed(raw, spans, options),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/** whisper.cpp as a transcription service (FFmpeg binary resolved per call). */
export function nodeTranscriptionService(ffmpeg?: () => string | undefined): TranscriptionService {
  return {
    transcribe: (file, request) =>
      transcribeMediaFile(file, {
        language: request.language,
        model: request.model,
        ...(request.hesitations === undefined ? {} : { hesitations: request.hesitations }),
        ffmpeg: ffmpeg?.(),
        signal: request.signal,
      }),
    detectLanguage: (file, request) => detectSpokenLanguage(file, { ...request, ffmpeg: ffmpeg?.() }),
    digest: fileDigest,
    missing: async ({ model }) => {
      const gap = await findWhisperGap({ model, words: true }, { ffmpeg: ffmpeg?.() });

      return gap && `${gap.what}: hesitations kept, silences cut as asked. ${gap.how}`;
    },
    pcm: (file) =>
      decodeMonoPcm(file, {
        ffmpeg: ffmpeg?.(),
        sampleRate: WHISPER_RATE,
        maxBytes: MAX_HESITATION_SECONDS * WHISPER_RATE * Float32Array.BYTES_PER_ELEMENT,
      }),
  };
}
