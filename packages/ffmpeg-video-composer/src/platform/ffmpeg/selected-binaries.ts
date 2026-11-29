import { container } from 'tsyringe';
import type { default as AbstractFFmpeg, FFmpegBinaries } from './AbstractFFmpeg';
import { ffmpegBinary, ffprobeBinary } from './binary-override';
import { FFPROBE_MISSING_MESSAGE } from './resolve-ffprobe';

// The binaries of the FFmpeg adapter the platform selected (ffmpeg-static's are not on PATH), for a Node service
// that spawns FFmpeg after a render; with no adapter, or one that spawns nothing, the configured binary, then PATH.

function selected(): FFmpegBinaries | null {
  return container.isRegistered('ffmpegAdapter') ? container.resolve<AbstractFFmpeg>('ffmpegAdapter').binaries : null;
}

export function selectedFfmpeg(): string {
  return selected()?.ffmpeg ?? ffmpegBinary();
}

/** The selected ffprobe; throws when the selected adapter has none (ffmpeg-static without ffprobe-static). */
export function selectedFfprobe(): string {
  const binaries = selected();

  if (!binaries) return ffprobeBinary();

  if (binaries.ffprobe === null) throw new Error(FFPROBE_MISSING_MESSAGE);

  return binaries.ffprobe;
}
