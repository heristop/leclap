import 'reflect-metadata';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { container } from 'tsyringe';
import '@/index';
import type { TemplateDescriptor } from '@/core/types';
import type { FFmpegBinaries } from '@/platform/ffmpeg/AbstractFFmpeg';
import { ffmpegBinary, ffprobeBinary } from '@/platform/ffmpeg/binary-override';
import { renderPoster } from '@/services/poster-node';

// The poster spawns the binaries of the FFmpeg adapter the platform selected (ffmpeg-static's are not on PATH),
// like the music adapter; without one it falls back to the configured binary, then PATH.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'leclap-poster-binaries-'));
const video = path.join(root, 'run.mp4');
const log = path.join(root, 'spawned.log');
const selected: { binaries: FFmpegBinaries | null } = { binaries: null };

function wrapper(name: string, real: string, exitCode?: number): string {
  const file = path.join(root, name);
  const body = exitCode === undefined ? `exec "${real}" "$@"` : `exit ${exitCode}`;
  fs.writeFileSync(file, `#!/bin/sh\necho ${name} >> "${log}"\n${body}\n`, { mode: 0o755 });

  return file;
}

const descriptor = {
  global: { fps: 30 },
  sections: [{ name: 'a', type: 'color_background', options: { duration: 2 } }],
} as unknown as TemplateDescriptor;

beforeAll(() => {
  execFileSync(
    ffmpegBinary(),
    ['-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=2', '-pix_fmt', 'yuv420p', video],
    { stdio: 'ignore' }
  );
  container.register('ffmpegAdapter', {
    useValue: {
      get binaries() {
        return selected.binaries;
      },
    },
  });
}, 60000);

afterAll(() => {
  selected.binaries = null;
  fs.rmSync(root, { recursive: true, force: true });
});

describe.runIf(process.platform !== 'win32')('renderPoster binaries', () => {
  it('spawns the selected adapter’s ffprobe and ffmpeg, not the ones on PATH', async () => {
    fs.rmSync(log, { force: true });
    selected.binaries = {
      ffmpeg: wrapper('adapter-ffmpeg', ffmpegBinary()),
      ffprobe: wrapper('adapter-ffprobe', ffprobeBinary()),
    };

    await renderPoster(video, descriptor, { out: path.join(root, 'a.webp'), at: 1 });

    expect(fs.readFileSync(log, 'utf8').trim().split('\n')).toEqual(['adapter-ffprobe', 'adapter-ffmpeg']);
  });

  it('names the failure when ffmpeg exits with an empty stderr', async () => {
    selected.binaries = {
      ffmpeg: wrapper('silent-ffmpeg', ffmpegBinary(), 1),
      ffprobe: wrapper('real-ffprobe', ffprobeBinary()),
    };

    await expect(renderPoster(video, descriptor, { out: path.join(root, 'b.webp'), at: 1 })).rejects.toThrow(
      /could not be encoded: \S/
    );
  });

  it('fails when ffmpeg exits 0 without writing a frame', async () => {
    selected.binaries = {
      ffmpeg: wrapper('empty-ffmpeg', ffmpegBinary(), 0),
      ffprobe: wrapper('real-ffprobe', ffprobeBinary()),
    };

    await expect(renderPoster(video, descriptor, { out: path.join(root, 'd.webp'), at: 1 })).rejects.toMatchObject({
      code: 'poster_failed',
      message: expect.stringMatching(/wrote no frame/),
    });
  });

  it('says ffprobe is missing when the selected adapter has none', async () => {
    selected.binaries = { ffmpeg: ffmpegBinary(), ffprobe: null };

    await expect(renderPoster(video, descriptor, { out: path.join(root, 'c.webp'), at: 1 })).rejects.toThrow(
      /ffprobe not found/
    );
  });
});
