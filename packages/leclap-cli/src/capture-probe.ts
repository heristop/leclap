import path from 'node:path';
import { FFmpegNodeAdapter } from 'ffmpeg-video-composer';

/** The size a capture displays at, read with the engine's own probe; null for anything it cannot read. */
export async function engineCaptureProbe(file: string): Promise<{ width: number; height: number } | null> {
  // Only a bound local file reaches the probe: never a url, never an option-looking name.
  if (!path.isAbsolute(file)) return null;

  try {
    const infos = await new FFmpegNodeAdapter().getInfos(file);

    if (!infos.width || !infos.height) return null;

    const turned = (infos.traits?.rotation ?? 0) % 180 !== 0;

    return turned ? { width: infos.height, height: infos.width } : { width: infos.width, height: infos.height };
  } catch {
    return null;
  }
}
