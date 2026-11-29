import { existsSync } from 'node:fs';
import path from 'node:path';

// The FFmpeg binary a host chose, in order: `ProjectConfig.ffmpegPath` (set per render by compile()), then
// LECLAP_FFMPEG_PATH (the CLI exports `ffmpeg` from leclap.config.json there). Every Node spawn of
// ffmpeg/ffprobe goes through these two. With neither, both are the bare names resolved on PATH.

export const FFMPEG_PATH_ENV = 'LECLAP_FFMPEG_PATH';

let configured: string | undefined;

/** The render's ProjectConfig.ffmpegPath; undefined hands the choice back to the env variable and PATH. */
export function setFfmpegPath(binary?: string): void {
  configured = binary;
}

function chosenBinary(): string | undefined {
  return configured ?? process.env[FFMPEG_PATH_ENV];
}

export function ffmpegBinary(): string {
  return chosenBinary() ?? 'ffmpeg';
}

/** The ffprobe beside the chosen `ffmpeg` binary when there is one, else the PATH lookup. */
export function ffprobeBinary(): string {
  const chosen = chosenBinary();

  if (!chosen) return 'ffprobe';

  const { dir, base, ext } = path.parse(chosen);

  if (!/^ffmpeg(\.exe)?$/i.test(base)) return 'ffprobe';

  const beside = path.join(dir, `ffprobe${ext}`);

  return existsSync(beside) ? beside : 'ffprobe';
}
