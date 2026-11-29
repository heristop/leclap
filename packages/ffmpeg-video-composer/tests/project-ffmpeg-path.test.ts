import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { compile, container } from '@/index';
import type { ProjectConfig, TemplateDescriptor } from '@/core/types';
import type AbstractFFmpeg from '@/platform/ffmpeg/AbstractFFmpeg';
import { FFMPEG_PATH_ENV, ffmpegBinary, setFfmpegPath } from '@/platform/ffmpeg/binary-override';
import { applyConfiguredFfmpeg } from '@/platform/ffmpeg/configured-ffmpeg-node';
import { testBuildDir } from './fixtures/build-dir';

// ProjectConfig.ffmpegPath picks the binary compile() spawns; it beats LECLAP_FFMPEG_PATH, which beats PATH.
let dir: string;
const saved = process.env[FFMPEG_PATH_ENV];

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-ffmpeg-'));
});

afterEach(() => {
  setFfmpegPath();
  if (saved === undefined) delete process.env[FFMPEG_PATH_ENV];
  if (saved !== undefined) process.env[FFMPEG_PATH_ENV] = saved;
  fs.rmSync(dir, { recursive: true, force: true });
});

// A stand-in ffmpeg that answers `-version` like the real one.
function fakeFfmpeg(): string {
  const file = path.join(dir, 'ffmpeg');
  fs.writeFileSync(file, '#!/bin/sh\necho "ffmpeg version 9.9-fake"\n');
  fs.chmodSync(file, 0o755);

  return file;
}

const card = {
  global: { orientation: 'landscape', musicEnabled: false },
  sections: [{ type: 'color_background', name: 'card', options: { duration: 1, backgroundColor: '#204060' } }],
} as unknown as TemplateDescriptor;

describe('ProjectConfig.ffmpegPath', () => {
  it('beats LECLAP_FFMPEG_PATH, and the env variable comes back once it is cleared', () => {
    process.env[FFMPEG_PATH_ENV] = '/env/ffmpeg';
    setFfmpegPath('/config/ffmpeg');

    expect(ffmpegBinary()).toBe('/config/ffmpeg');

    setFfmpegPath();

    expect(ffmpegBinary()).toBe('/env/ffmpeg');
  });

  it('makes compile() spawn the configured binary, naming it when it does not run', async () => {
    const missing = path.join(dir, 'missing-ffmpeg');
    const errors: Error[] = [];
    const config = { buildDir: testBuildDir('project-ffmpeg-path'), ffmpegPath: missing } as unknown as ProjectConfig;

    expect(await compile(config, card, { onError: (error) => errors.push(error) })).toBeNull();
    expect(errors.map((error) => error.message).join('\n')).toContain(missing);
  }, 60000);

  it('registers a Node adapter on the configured binary, and restores the detected one without it', async () => {
    // Its own detected adapter, so the test never depends on an earlier compile() having registered one.
    const detected = { binaries: { ffmpeg: 'detected-ffmpeg' } } as unknown as AbstractFFmpeg;
    container.registerInstance('ffmpegAdapter', detected);
    const ffmpeg = fakeFfmpeg();

    await applyConfiguredFfmpeg(ffmpeg);

    expect(container.resolve<AbstractFFmpeg>('ffmpegAdapter').binaries?.ffmpeg).toBe(ffmpeg);

    await applyConfiguredFfmpeg(undefined);

    expect(container.resolve<AbstractFFmpeg>('ffmpegAdapter')).toBe(detected);
  });
});
