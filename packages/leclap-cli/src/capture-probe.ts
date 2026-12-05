import path from 'node:path';
import { FFmpegNodeAdapter } from 'ffmpeg-video-composer';

type FFMpegInfos = Awaited<ReturnType<FFmpegNodeAdapter['getInfos']>>;

type Probed = { width: number; height: number; duration?: number };

// The display size (a rotated capture turned) and the length, when the container reports one.
function probed(infos: FFMpegInfos & { width: number; height: number }): Probed {
  const turned = (infos.traits?.rotation ?? 0) % 180 !== 0;
  const size = turned ? { width: infos.height, height: infos.width } : { width: infos.width, height: infos.height };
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
    const infos = await new FFmpegNodeAdapter().getInfos(file);

    if (!infos.width || !infos.height) return null;

    return probed({ ...infos, width: infos.width, height: infos.height });
  } catch {
    return null;
  }
}
