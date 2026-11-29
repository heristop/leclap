import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { FFMPEG_PATH_ENV, ffmpegBinary, ffprobeBinary } from '@/platform/ffmpeg/binary-override';
import FFmpegNodeAdapter from '@/platform/ffmpeg/FFmpegNodeAdapter';
import { FFmpegAvailability, FFmpegDetector } from '@/platform/ffmpeg/FFmpegDetector';
import { ffmpegBinary as probedBinary } from '@/services/geometry/drawtext-probe';
import * as filterScripts from '@/platform/ffmpeg/filter-scripts-node';

let dir: string;
const saved = process.env[FFMPEG_PATH_ENV];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ffmpeg-override-'));
});

afterEach(() => {
  if (saved === undefined) delete process.env[FFMPEG_PATH_ENV];
  if (saved !== undefined) process.env[FFMPEG_PATH_ENV] = saved;

  fs.rmSync(dir, { recursive: true, force: true });
});

describe('FFmpeg binary override', () => {
  it('is the bare PATH lookup without the env variable', () => {
    delete process.env[FFMPEG_PATH_ENV];

    expect([ffmpegBinary(), ffprobeBinary()]).toEqual(['ffmpeg', 'ffprobe']);
    expect(new FFmpegNodeAdapter().binaries).toEqual({ ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' });
  });

  it('hands the chosen ffmpeg and the ffprobe beside it to the Node adapter', () => {
    const ffmpeg = path.join(dir, 'ffmpeg');
    const ffprobe = path.join(dir, 'ffprobe');
    fs.writeFileSync(ffmpeg, '');
    fs.writeFileSync(ffprobe, '');
    process.env[FFMPEG_PATH_ENV] = ffmpeg;

    expect(new FFmpegNodeAdapter().binaries).toEqual({ ffmpeg, ffprobe });
  });

  it('never reuses a binary that is not named ffmpeg as the ffprobe', () => {
    fs.writeFileSync(path.join(dir, 'ffprobe'), '');
    process.env[FFMPEG_PATH_ENV] = path.join(dir, 'my-ffmpeg-build');

    expect(ffprobeBinary()).toBe('ffprobe');
  });

  it('keeps the PATH ffprobe when none sits beside the chosen ffmpeg', () => {
    process.env[FFMPEG_PATH_ENV] = path.join(dir, 'ffmpeg');

    expect(ffprobeBinary()).toBe('ffprobe');
  });

  it('makes system detection run the chosen binary, naming it when it fails', async () => {
    process.env[FFMPEG_PATH_ENV] = path.join(dir, 'missing-ffmpeg');
    const result = await FFmpegDetector.detectSystemFFmpeg();

    expect(result.availability).toBe(FFmpegAvailability.NONE);
    expect(result.error).toContain('missing-ffmpeg');
  });

  it('probes drawtext on the chosen binary for a system detection', () => {
    process.env[FFMPEG_PATH_ENV] = '/opt/ffmpeg/bin/ffmpeg';

    expect(probedBinary({ availability: FFmpegAvailability.SYSTEM, path: '/opt/ffmpeg/bin/ffmpeg' })).toBe(
      '/opt/ffmpeg/bin/ffmpeg'
    );
  });

  it('reads the option-file syntax of the chosen binary for a long filtergraph', async () => {
    process.env[FFMPEG_PATH_ENV] = path.join(dir, 'missing-ffmpeg');
    const syntax = vi.spyOn(filterScripts, 'optionFileSyntaxOf').mockResolvedValue('slash');
    const graph = 'x'.repeat(70 * 1024);

    await new FFmpegNodeAdapter().execute(`-i in.mp4 -vf "${graph}" out.mp4`).catch(() => undefined);

    expect(syntax).toHaveBeenCalledWith(path.join(dir, 'missing-ffmpeg'));
    syntax.mockRestore();
  });
});
