import path from 'node:path';
import { FFmpegNodeAdapter } from 'ffmpeg-video-composer';

type FFMpegInfos = Awaited<ReturnType<FFmpegNodeAdapter['getInfos']>>;

type Probed = { width: number; height: number; duration?: number };

/** The size a probed clip displays at (a rotated one turned), or null when it reports none. */
export function displaySize({ width, height, traits }: FFMpegInfos): { width: number; height: number } | null {
  if (!width || !height) return null;

  return (traits?.rotation ?? 0) % 180 === 0 ? { width, height } : { width: height, height: width };
}

// The display size and the length, when the container reports one.
function probed(infos: FFMpegInfos): Probed | null {
  const size = displaySize(infos);

  if (!size) return null;

  const duration = infos.duration ?? infos.tagDuration;

  return typeof duration === 'number' && duration > 0 ? { ...size, duration } : size;
}

/**
 * The size a capture displays at, and its length when the container reports one, read with the engine's own probe;
 * null for anything it cannot read.
 */
export async function engineCaptureProbe(file: string): Promise<Probed | null> {
  // Only a bound local file reaches the probe: never a url, never an option-looking name.
  if (!path.isAbsolute(file)) return null;

  try {
    return probed(await new FFmpegNodeAdapter().getInfos(file));
  } catch {
    return null;
  }
}
