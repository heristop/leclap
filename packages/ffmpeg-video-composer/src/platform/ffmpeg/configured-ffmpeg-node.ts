import { container } from 'tsyringe';
import type AbstractFFmpeg from './AbstractFFmpeg';
import FFmpegNodeAdapter from './FFmpegNodeAdapter';
import { setFfmpegPath } from './binary-override';
import { FFmpegAvailability, FFmpegDetector } from './FFmpegDetector';
import PlatformBridge from '../PlatformBridge';

// ProjectConfig.ffmpegPath for one render (Node entry): the binary every spawn uses, ahead of
// LECLAP_FFMPEG_PATH and detection. The first render naming a path checks that it runs (no fallback: the error
// names it) and swaps in a Node adapter for it; a render without one gets the detected adapter back, detecting
// it then when the platform started with only a configured binary (detection found none).

const TOKEN = 'ffmpegAdapter';

let adopted: { path: string; detected: AbstractFFmpeg | undefined } | undefined;

function registered(): AbstractFFmpeg | undefined {
  return container.isRegistered(TOKEN) ? container.resolve<AbstractFFmpeg>(TOKEN) : undefined;
}

// The detected adapter registered again, or detected now (the bridge throws when there is none). The path's
// adapter is forgotten only once its replacement is registered: a failed detection is tried again next time.
async function restoreDetected(): Promise<void> {
  const detected = adopted ? adopted.detected : registered();

  container.registerInstance(TOKEN, detected ?? (await new PlatformBridge().create('ffmpeg')));
  adopted = undefined;
}

/**
 * The FFmpeg detection finds when the platform starts. It never sees a render's own ffmpegPath: what it finds
 * is the FFmpeg of every render without one. A compile naming ffmpegPath still starts with none found: its
 * binary stands in for that render, and a later compile without one detects again (restoreDetected).
 */
export async function detectedFfmpeg<T>(detect: () => Promise<T>, configured: boolean): Promise<T | null> {
  setFfmpegPath();

  try {
    return await detect();
  } catch (error) {
    if (!configured) throw error;

    return null;
  }
}

export async function applyConfiguredFfmpeg(ffmpegPath: string | undefined): Promise<void> {
  setFfmpegPath(ffmpegPath);

  if (ffmpegPath === undefined) return restoreDetected();

  if (adopted?.path === ffmpegPath) return;

  const detection = await FFmpegDetector.detect({ ffmpegPath });

  // The registered adapters stay as they are: the next render's own path, or its lack of one, sorts them.
  if (detection.availability !== FFmpegAvailability.SYSTEM) {
    setFfmpegPath();

    throw new Error(`ffmpegPath ${ffmpegPath} does not run: ${detection.error ?? 'unknown error'}`);
  }

  const detected = adopted ? adopted.detected : registered();

  container.registerInstance(TOKEN, new FFmpegNodeAdapter());
  adopted = { path: ffmpegPath, detected };
}
