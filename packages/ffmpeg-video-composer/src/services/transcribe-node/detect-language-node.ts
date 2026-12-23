// The language spoken in a clip, by whisper.cpp's own detection on stretches of its speech
// (core/footage/detection-window.ts). Node only; needs the whisper-cli backend and a multilingual model.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  agreedLanguage,
  DETECTION_SECONDS,
  detectionWindows,
  SURE_LANGUAGE,
  type DetectedLanguage,
} from '@/core/footage/detection-window';
import { frameLevels } from '@/core/footage/filler-refine';
import { FILLER_DEFAULTS } from '@/core/footage/keep-ranges';
import { decodeMonoPcm } from '../../platform/ffmpeg/decode-pcm-node';
import { detectWhisperBackend, transcriberUnavailable } from './whisper-detect';
import { ensureWhisperModel, type WhisperModelName } from './whisper-models';
import { runProcess, type ProcessRunner } from './whisper-run';

const RATE = 16000;

export interface DetectLanguageOptions {
  model?: WhisperModelName;
  /** Download the model when missing (the explicit opt-in). */
  download?: boolean;
  ffmpeg?: string;
  signal?: AbortSignal;
}

/** Reads "auto-detected language: fr (p = 0.987)" from whisper-cli's log. */
export function parseDetectedLanguage(log: string): DetectedLanguage | null {
  const match = /auto-detected language: ([a-z]{2,3}) \(p = ([\d.]+)\)/.exec(log);

  return match ? { language: match[1], confidence: Number(match[2]) } : null;
}

/** Listens to the windows in order, stopping at the first sure one. */
export async function listenForLanguage(
  windows: readonly number[],
  listen: (start: number) => Promise<DetectedLanguage | null>,
  heard: readonly DetectedLanguage[] = []
): Promise<DetectedLanguage | null> {
  if (windows.length === 0) return agreedLanguage(heard);

  const [start, ...rest] = windows;
  const found = await listen(start);

  if (found && found.confidence >= SURE_LANGUAGE) return found;

  return listenForLanguage(rest, listen, found ? [...heard, found] : heard);
}

interface Listener {
  file: string;
  binary: string;
  model: string;
  ffmpeg: string;
  dir: string;
  signal?: AbortSignal;
  run: ProcessRunner;
}

async function listenAt(listener: Listener, start: number): Promise<DetectedLanguage | null> {
  const { file, binary, model, ffmpeg, dir, signal, run } = listener;
  const wav = path.join(dir, 'window.wav');
  const read = ['-hide_banner', '-nostdin', '-v', 'error', '-y', '-ss', String(start), '-i', file];
  const write = ['-t', String(DETECTION_SECONDS), '-vn', '-ac', '1', '-ar', String(RATE), '-c:a', 'pcm_s16le', wav];

  await run(ffmpeg, [...read, ...write], { signal });

  const { stdout, stderr } = await run(binary, ['-m', model, '-f', wav, '-l', 'auto', '-dl'], { signal });

  return parseDetectedLanguage(`${stdout}\n${stderr}`);
}

/** The language spoken in `file` and how sure Whisper is of it, or null when it hears no speech to name. */
export async function detectSpokenLanguage(
  file: string,
  options: DetectLanguageOptions = {}
): Promise<DetectedLanguage | null> {
  const ffmpeg = options.ffmpeg ?? 'ffmpeg';
  const { signal } = options;
  const backend = await detectWhisperBackend({ ffmpeg });

  if (!backend) throw transcriberUnavailable();

  // FFmpeg's whisper filter does not report the language it detects.
  if (backend.kind !== 'whisper-cli') return null;

  const model = await ensureWhisperModel(options.model ?? FILLER_DEFAULTS.model, {
    download: options.download,
    signal,
  });
  const { samples, sampleRate } = await decodeMonoPcm(file, { ffmpeg, sampleRate: RATE, signal });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-language-'));

  try {
    const listener: Listener = { file, binary: backend.binary, model, ffmpeg, dir, signal, run: runProcess };

    return await listenForLanguage(detectionWindows(frameLevels(samples, sampleRate)), (start) =>
      listenAt(listener, start)
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
