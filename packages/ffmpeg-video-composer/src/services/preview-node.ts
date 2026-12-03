// Node only: the looping animated WebP `leclap render --preview` writes next to the video. It is cut from the
// finished video (one decode, no second render) from one second before the first comparison hold to its end, so
// it shows exactly what the video shows. FFmpeg is the binary the caller selected (the adapter's, like the poster).
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { TemplateDescriptor } from '@/core/types';
import { WEBP_MISSING, WEBP_UNAVAILABLE_HINT, firstHold, firstWalkthroughSpan } from './poster-node';

const run = promisify(execFile);
const LEAD_IN_SECONDS = 1;
const SCALE_DOWN = 0.75;

export const PREVIEW_DEFAULTS = { width: 640, fps: 12, seconds: 4, budgetBytes: 2 * 1024 * 1024 } as const;

export type PreviewErrorCode = 'preview_webp_unavailable' | 'preview_failed';

export class PreviewError extends Error {
  constructor(
    message: string,
    readonly code: PreviewErrorCode,
    readonly hint?: string
  ) {
    super(message);
    this.name = 'PreviewError';
  }
}

export interface PreviewOptions {
  from: number;
  to: number;
  width: number;
  fps: number;
  budgetBytes: number;
}

export interface PreviewResult {
  path: string;
  bytes: number;
  frames: number;
  width: number;
  warnings: string[];
}

// A walkthrough-only video has no hold: the preview runs from its first step, at most `seconds` long.
function walkthroughWindow(descriptor: TemplateDescriptor, seconds: number): { from: number; to: number } {
  const step = firstWalkthroughSpan(descriptor);

  if (!step) return { from: 0, to: seconds };

  return { from: step.start, to: Number(Math.min(step.end, step.start + seconds).toFixed(6)) };
}

/**
 * The window `--preview` shows: 1 s before the first comparison hold to its end, at most `seconds` long; else
 * the first walkthrough step; else the first seconds.
 */
export function previewWindow(descriptor: TemplateDescriptor, seconds: number): { from: number; to: number } {
  const hold = firstHold(descriptor);

  if (!hold) return walkthroughWindow(descriptor, seconds);

  const from = Math.max(0, hold.from - LEAD_IN_SECONDS);

  return { from: Number(from.toFixed(6)), to: Number(Math.min(hold.to, from + seconds).toFixed(6)) };
}

function evenWidth(width: number): number {
  return Math.max(2, Math.round(width / 2) * 2);
}

async function encode(video: string, out: string, options: PreviewOptions, width: number, ffmpeg: string) {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-ss',
    options.from.toFixed(3),
    '-to',
    options.to.toFixed(3),
    '-i',
    video,
    '-vf',
    `fps=${options.fps},scale=${width}:-2`,
    '-c:v',
    'libwebp',
    '-loop',
    '0',
    '-quality',
    '70',
    '-an',
    out,
  ];

  try {
    await run(ffmpeg, args);
  } catch (error) {
    const failure = error as { stderr?: string; message: string };
    const stderr = failure.stderr?.trim() ? failure.stderr : failure.message;

    if (WEBP_MISSING.test(stderr)) {
      throw new PreviewError(
        'this FFmpeg has no WebP encoder (libwebp)',
        'preview_webp_unavailable',
        WEBP_UNAVAILABLE_HINT
      );
    }

    throw new PreviewError(`the preview could not be encoded: ${stderr.trim().split('\n').at(-1)}`, 'preview_failed');
  }
}

// Each frame of an animated WebP is one ANMF chunk of the RIFF container: walked, not searched for, so the same
// four bytes inside a compressed payload are never counted.
async function framesOf(file: string): Promise<number> {
  const bytes = await fs.readFile(file);
  let offset = 12;
  let frames = 0;

  while (offset + 8 <= bytes.length) {
    if (bytes.toString('latin1', offset, offset + 4) === 'ANMF') frames += 1;

    // Chunks are padded to an even size.
    offset += 8 + bytes.readUInt32LE(offset + 4) + (bytes.readUInt32LE(offset + 4) % 2);
  }

  return frames;
}

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

/**
 * Writes the looping WebP of `video` between `options.from` and `options.to`. Over the budget it is encoded once
 * more at three quarters of the width; still over, it is kept with a `preview_too_large` warning.
 * Throws a PreviewError (`preview_webp_unavailable` for an FFmpeg without libwebp).
 */
export async function renderPreview(
  video: string,
  out: string,
  options: PreviewOptions,
  ffmpeg: string
): Promise<PreviewResult> {
  await fs.mkdir(path.dirname(out), { recursive: true });

  let width = evenWidth(options.width);

  await encode(video, out, options, width, ffmpeg);

  let { size } = await fs.stat(out);

  if (size > options.budgetBytes) {
    // The retry goes beside the first file: a failed retry leaves the usable first preview in place.
    const retry = `${out}.retry.webp`;
    const smaller = evenWidth(width * SCALE_DOWN);

    try {
      await encode(video, retry, options, smaller, ffmpeg);
      await fs.rename(retry, out);
      width = smaller;
      size = (await fs.stat(out)).size;
    } finally {
      await fs.rm(retry, { force: true });
    }
  }

  const warnings =
    size > options.budgetBytes
      ? [
          `preview_too_large: ${megabytes(size)} MB at ${width} px, over the ${megabytes(options.budgetBytes)} MB budget; ` +
            'the preview is kept and may be left out (the inline video is the evidence)',
        ]
      : [];

  return { path: out, bytes: size, frames: await framesOf(out), width, warnings };
}
