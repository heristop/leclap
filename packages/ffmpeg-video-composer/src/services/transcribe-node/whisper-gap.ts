// What this machine lacks to run a Whisper pass, checked before any slow work and shared by the render, the CLI and
// `leclap diagnose`: the program, then the model. Something missing is not a failure: a pass that can do without
// Whisper goes on and says so. A Whisper that is there and fails (a crash, a corrupt model, a wrong path in the
// environment) is one, and is never reported from here.

import { detectWhisperBackend, type DetectOptions } from './whisper-detect';
import { isModelAvailable, modelMegabytes, type WhisperModelName } from './whisper-models';

export interface WhisperNeed {
  model: WhisperModelName;
  /** The time of each word is needed (the hesitations): only whisper.cpp's own program gives them. */
  words?: boolean;
}

export interface WhisperGap {
  code: 'transcriber_unavailable' | 'whisper_model_missing';
  part: 'program' | 'model';
  model: WhisperModelName;
  /** Size of the model to download, 0 when it is already there. */
  megabytes: number;
  /** One plain line: "Whisper not found". */
  what: string;
  /** How to get the full mode. */
  how: string;
}

export const WHISPER_PROJECT = 'https://github.com/ggml-org/whisper.cpp';

function modelHint(model: WhisperModelName, megabytes: number): string {
  return `run again with --download-model to fetch the ${model} model (${megabytes} MB, once)`;
}

export async function findWhisperGap(need: WhisperNeed, options: DetectOptions = {}): Promise<WhisperGap | null> {
  const { model } = need;
  const [backend, ready] = [await detectWhisperBackend(options), isModelAvailable(model, options.env)];
  const megabytes = ready ? 0 : modelMegabytes(model);

  if (!backend || (need.words && backend.kind !== 'whisper-cli')) {
    return {
      code: 'transcriber_unavailable',
      part: 'program',
      model,
      megabytes,
      what: 'Whisper not found',
      how:
        `Install whisper.cpp (Homebrew: brew install whisper.cpp; other systems: ${WHISPER_PROJECT}) so that ` +
        `whisper-cli is on PATH${ready ? '' : `, then ${modelHint(model, megabytes)}`}.`,
    };
  }

  if (ready) return null;

  const hint = modelHint(model, megabytes);

  return {
    code: 'whisper_model_missing',
    part: 'model',
    model,
    megabytes,
    what: `Whisper ${model} model not found`,
    how: `${hint[0].toUpperCase()}${hint.slice(1)}.`,
  };
}
